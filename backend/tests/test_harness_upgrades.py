"""Suite di test completa per gli upgrade DeepSeek Harness / OmniLocal (Core + Pro).

I test Pro usano `pytest.importorskip` o `pro_bridge.is_pro_disabled()` così la CI
Core-only (`OMNILOCAL_DISABLE_PRO=1`) rimane sempre 100% verde.
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import database
import pc_agent
import pro_bridge
from services import capabilities_guide, compaction_engine, llm_runtime


# ---------------------------------------------------------------------------
# 1. Self-Help & OMNILOCAL_FEATURES_GUIDE.md
# ---------------------------------------------------------------------------

def test_self_help_guide_exists_and_triggers():
    guide_text = capabilities_guide.load_omnilocal_guide()
    assert "OmniLocal" in guide_text
    assert "/compact" in guide_text or "compact" in guide_text.lower()
    assert capabilities_guide.is_self_help_query("come usarti meglio?")
    assert capabilities_guide.is_self_help_query("Cosa sai fare su questo PC?")
    assert capabilities_guide.is_self_help_query("quali comandi disponibili hai")
    assert not capabilities_guide.is_self_help_query("quanto costa un etto di prosciutto")

    ctx = capabilities_guide.build_self_help_context("come usarti meglio")
    assert "GUIDA UFFICIALE OMNILOCAL" in ctx
    assert "stato live" in ctx.lower() or "pro" in ctx.lower()

    tool_res = asyncio.run(pc_agent.execute_tool("get_omnilocal_guide", {"section": "comandi"}))
    assert "OmniLocal" in tool_res


# ---------------------------------------------------------------------------
# 2. Compattazione 3 livelli (L1 Tool Pruner, L2 Image Offload, L3 Checkpoint)
# ---------------------------------------------------------------------------

def test_compaction_3level_l1_l2_l3():
    big_tool_out = ("A" * 5000) + "MIDDLE_NOISE" + ("Z" * 5000)
    msgs = [
        {"role": "system", "content": "Sei OmniLocal"},
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "Analizza questo vecchio screenshot"},
                {"type": "image_url", "image_url": {"url": "data:image/png;base64," + ("x" * 2000)}},
            ],
        },
        {
            "role": "assistant",
            "content": None,
            "tool_calls": [{"id": "c1", "function": {"name": "read_file", "arguments": '{"path": "backend/main.py", "start_line": 1, "end_line": 50}'}}],
        },
        {"role": "tool", "tool_call_id": "c1", "content": big_tool_out},
        {"role": "assistant", "content": "Ho analizzato backend/main.py."},
        {"role": "user", "content": "Ora controlla il resto"},
        {"role": "assistant", "content": "Procedo con la verifica."},
        {"role": "user", "content": "Ultimo turno utente"},
        {"role": "assistant", "content": "Ultima risposta"},
    ]

    # L1 tool pruner
    pruned, l1_cnt = compaction_engine.prune_tool_results(msgs, keep_recent_messages=2)
    assert l1_cnt == 1
    assert "L1 tool output pruner" in pruned[3]["content"]
    assert pruned[3]["content"].startswith("A" * 100)
    assert pruned[3]["content"].endswith("Z" * 100)

    # L2 image offload
    offloaded, l2_cnt = compaction_engine.offload_old_images(msgs, keep_last_user_images=True)
    assert l2_cnt == 1
    assert isinstance(offloaded[1]["content"], str)
    assert "L2 offload" in offloaded[1]["content"]

    # L3 checkpoint con budget stretto
    compacted, stats = compaction_engine.compact_working_messages_3level(
        msgs,
        context_window=8192,
        max_total_chars=2000,
        keep_recent=2,
    )
    assert stats["level_applied"] == 3
    assert any("CHECKPOINT STRUTTURATO L3" in str(m.get("content") or "") for m in compacted)


# ---------------------------------------------------------------------------
# 3. LLM Runtime: Sampling anti-drift Qwen/IQ4, CJK drift, KV-cache, Aux
# ---------------------------------------------------------------------------

def test_llm_runtime_sampling_cjk_and_kv_context():
    # Preset automatico anti-drift su Qwen4 IQ4 locale (Strata)
    params = llm_runtime.build_sampling_params(
        {"temperature": "0.7", "top_p": "auto", "min_p": "auto", "repeat_penalty": "auto", "presence_penalty": "auto"},
        model_id="qwen4-35b-a3b-ud-iq4_xs",
        provider="strata",
        is_local_llama=False,
    )
    assert params["temperature"] == 0.55
    assert params["top_p"] == 0.9
    assert params["min_p"] == 0.05
    assert params["repeat_penalty"] == 1.08
    assert params["presence_penalty"] == 0.12

    # Auto-detection per altre famiglie locali (Gemma, DeepSeek, Llama/Mistral)
    gemma_p = llm_runtime.build_sampling_params({"sampling_preset": "auto", "temperature": "0.7"}, model_id="gemma4-27b-balanced", provider="strata")
    assert gemma_p["top_k"] == 64 and gemma_p["top_p"] == 0.95

    ds_p = llm_runtime.build_sampling_params({"sampling_preset": "auto", "temperature": "0.7"}, model_id="deepseek-r1-distill-32b", provider="strata")
    assert ds_p["temperature"] == 0.6 and ds_p["top_p"] == 0.95

    llama_p = llm_runtime.build_sampling_params({"sampling_preset": "auto", "temperature": "0.7"}, model_id="llama-4-scout", provider="strata")
    assert llama_p["temperature"] == 0.65 and llama_p["top_p"] == 0.92

    # Preset espliciti (Preciso / Creativo / Custom)
    prec_p = llm_runtime.build_sampling_params({"sampling_preset": "precise"}, model_id="any-model", provider="strata")
    assert prec_p["temperature"] == 0.2 and prec_p["top_p"] == 0.85

    cust_p = llm_runtime.build_sampling_params({"sampling_preset": "custom", "temperature": "0.7", "top_p": "auto"}, model_id="qwen4-35b-ud-iq4", provider="strata")
    assert cust_p == {"temperature": 0.7}

    # API cloud non riceve min_p/repeat_penalty
    cloud_params = llm_runtime.build_sampling_params(
        {"temperature": "0.6", "top_p": "0.95", "min_p": "0.05", "repeat_penalty": "1.1"},
        model_id="openai/gpt-4o-mini",
        provider="api",
        is_local_llama=False,
    )
    assert "min_p" not in cloud_params
    assert "repeat_penalty" not in cloud_params
    assert cloud_params["top_p"] == 0.95

    # CJK drift detector
    assert llm_runtime.has_unexpected_cjk_drift("Sono entrato in un loop di 查重 identici con 收获.", "Analizza il bug")
    assert not llm_runtime.has_unexpected_cjk_drift("Risposta normale in italiano pulito.", "Analizza il bug")
    assert not llm_runtime.has_unexpected_cjk_drift("In cinese si scrive 查重.", "Come si dice duplicato in cinese?")

    # <runtime_context> block
    ctx = llm_runtime.build_runtime_context_block(language="it", sandbox_mode="workspace-write", is_web_focus=True)
    assert "<runtime_context>" in ctx and "</runtime_context>" in ctx
    assert "sandbox_mode: workspace-write" in ctx

    # Auxiliary target fallback
    main_t = {"provider": "strata", "v1_url": "http://127.0.0.1:18500/v1", "model_id": "qwen4-35b", "headers": {}}
    assert llm_runtime.resolve_auxiliary_target({}, main_t)["model_id"] == "qwen4-35b"
    assert llm_runtime.resolve_auxiliary_target({"auxiliary_model": "qwen3-4b"}, main_t)["model_id"] == "qwen3-4b"


# ---------------------------------------------------------------------------
# 4. Anti-Loop (near-duplicate + ciclo A->B->A->B) & Safe FS (read-before-edit + apply_patch)
# ---------------------------------------------------------------------------

def test_antiloop_signatures_and_alternating_cycle():
    s1 = pc_agent._normalize_tool_signature("grep_search", {"pattern": "foo   bar", "path": "src"})
    s2 = pc_agent._normalize_tool_signature("grep_search", {"path": "src", "pattern": "foo bar", "glob": ""})
    assert s1 == s2
    assert pc_agent._detect_alternating_cycle(["A", "B", "A", "B"])
    assert not pc_agent._detect_alternating_cycle(["A", "B", "C", "B"])


def test_safe_fs_staleness_and_atomic_apply_patch():
    tmp_dir = pc_agent.DEFAULT_CWD / "scratch" / "_test_harness"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    f1 = tmp_dir / "sample1.txt"
    f2 = tmp_dir / "sample2.txt"
    try:
        f1.write_text("alpha = 1\nbeta = 2\n", encoding="utf-8")
        f2.write_text("gamma = 3\n", encoding="utf-8")
        conv_id = "test_safe_fs_conv"

        # 1. Read records snapshot
        read_out = pc_agent._tool_read_file(str(f1), conv_id=conv_id)
        assert "alpha = 1" in read_out

        # 2. External modification triggers staleness error
        f1.write_text("alpha = 999\nbeta = 2\n", encoding="utf-8")
        # Force mtime_ns delta on fast filesystems
        st = f1.stat()
        os.utime(f1, ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000))
        stale_res = pc_agent._tool_edit_file(str(f1), "beta = 2", "beta = 3", access_level="standard", conv_id=conv_id)
        assert stale_res.startswith("ERROR:") and "modificato esternamente" in stale_res

        # 3. Re-read clears staleness, then atomic patch fails cleanly if one hunk fails
        pc_agent._tool_read_file(str(f1), conv_id=conv_id)
        bad_patch = pc_agent._tool_apply_patch(
            [
                {"path": str(f1), "target": "beta = 2", "replacement": "beta = 20"},
                {"path": str(f2), "target": "NON_EXISTENT", "replacement": "x"},
            ],
            access_level="standard",
            conv_id=conv_id,
        )
        assert bad_patch.startswith("ERROR:")
        # Atomicity verified: f1 was NOT modified!
        assert "beta = 2\n" in f1.read_text(encoding="utf-8")

        # 4. Valid multi-file atomic patch succeeds
        good_patch = pc_agent._tool_apply_patch(
            [
                {"path": str(f1), "target": "beta = 2", "replacement": "beta = 20"},
                {"path": str(f2), "target": "gamma = 3", "replacement": "gamma = 30"},
            ],
            access_level="standard",
            conv_id=conv_id,
        )
        assert good_patch.startswith("Atomic patch applied cleanly")
        assert "beta = 20" in f1.read_text(encoding="utf-8")
        assert "gamma = 30" in f2.read_text(encoding="utf-8")

        # 5. Sandbox read-only blocks mutations
        ro_res = asyncio.run(
            pc_agent.execute_tool(
                "write_file",
                {"path": str(f1), "content": "nope"},
                sandbox_mode="read-only",
            )
        )
        assert "read-only" in ro_res
    finally:
        for fp in (f1, f2):
            try:
                fp.unlink()
            except OSError:
                pass


# ---------------------------------------------------------------------------
# 5. DB: Session Goals, Feedback, Past Search, Fork, Scheduled Tasks & Capability Seams
# ---------------------------------------------------------------------------

def test_db_goals_feedback_fork_search_and_pro_bridge_seams():
    conv = database.create_conversation(title="Test Harness Conv")
    cid = conv["id"]
    try:
        m1 = database.add_message(cid, "user", "Parlami della strategia Qwen4 unique_token_xyz")
        m2 = database.add_message(cid, "assistant", "Ecco i dettagli sulla strategia Qwen4.")
        m3 = database.add_message(cid, "user", "Secondo messaggio")

        # Goal CRUD
        g = database.upsert_session_goal(cid, title="Completare audit", criteria="0 errori")
        assert g["title"] == "Completare audit"
        assert database.get_session_goal(cid)["status"] == "active"

        # Feedback CRUD
        fb = database.set_message_feedback(cid, m2["id"], "down", note="test")
        assert fb["rating"] == "down"
        assert m2["id"] in database.get_negative_feedback_message_ids()
        assert database.get_conversation_feedback_map(cid)[m2["id"]] == "down"

        # Search past conversations
        hits = database.search_conversations_text("unique_token_xyz")
        assert any(h["conversation_id"] == cid for h in hits)
        ex = database.read_conversation_excerpt(cid, offset=0, limit=5)
        assert ex and ex["total_messages"] == 3

        # Fork conversation up to m2 (should copy only 2 messages)
        forked = database.fork_conversation(cid, up_to_message_id=m2["id"])
        assert forked is not None
        assert forked["copied_messages"] == 2
        database.delete_conversation(forked["id"])

        # Scheduled task CRUD
        st = database.create_scheduled_task(name="Test Cron", prompt="Saluta", schedule_type="interval", interval_minutes=30)
        assert database.get_scheduled_task(st["id"])["enabled"] is True
        database.update_scheduled_task(st["id"], enabled=False)
        assert database.get_scheduled_task(st["id"])["enabled"] is False
        assert database.delete_scheduled_task(st["id"]) is True
    finally:
        database.delete_conversation(cid)

    # Capability seams registry
    pro_bridge.register_capability("dummy_test_cap", {"ok": True})
    try:
        if pro_bridge.is_pro_disabled():
            assert pro_bridge.get_capability("dummy_test_cap") is None
        else:
            assert pro_bridge.get_capability("dummy_test_cap") == {"ok": True}
    finally:
        pro_bridge.unregister_capability("dummy_test_cap")


# ---------------------------------------------------------------------------
# 6. Active SSE sequential cursor + 90s terminal cache (APK reconnection)
# ---------------------------------------------------------------------------

def test_active_chat_seq_and_terminal_cache():
    from routers import chat as chat_router

    cid = "test_seq_conv_123"
    chat_router._ACTIVE_CHAT_STATE[cid] = {
        "seq": 0,
        "events": [],
        "content": "",
        "reasoning": "",
        "tool_events": [],
        "plan_steps": [],
        "deliverables": [],
        "status_message": "",
        "agent_meta": None,
        "completed_message_id": "",
        "updated_at": 0.0,
    }
    try:
        chat_router._update_active_chat_state_from_chunk(cid, 'data: {"type":"content","delta":"Ciao "}\n\n')
        chat_router._update_active_chat_state_from_chunk(cid, 'data: {"type":"content","delta":"Matteo"}\n\n')
        chat_router._update_active_chat_state_from_chunk(cid, 'data: {"type":"done","message_id":"msg-99","content":"Ciao Matteo"}\n\n')
        st = chat_router._ACTIVE_CHAT_STATE[cid]
        assert st["seq"] == 3
        assert st["content"] == "Ciao Matteo"
        assert st["completed_message_id"] == "msg-99"
    finally:
        chat_router._ACTIVE_CHAT_STATE.pop(cid, None)


# ---------------------------------------------------------------------------
# 7. Pro-only Tests (automatically skipped in Core-only CI)
# ---------------------------------------------------------------------------

def test_pro_training_anti_spam_digest_and_cooldown():
    if pro_bridge.is_pro_disabled():
        pytest.skip("Pro disabilitato in modalità Core-only")
    train_svc = pytest.importorskip("features.training.service")
    assert "🩺 Briefing Mattutino Salute" in train_svc.DIGEST_TITLES
    assert "Training personale · Promemoria" in train_svc.DIGEST_TITLES


def test_pro_ptc_runtime_readonly_sandbox():
    if pro_bridge.is_pro_disabled():
        pytest.skip("Pro disabilitato in modalità Core-only")
    ptc = pytest.importorskip("ptc_runtime")
    ok_res = ptc.run_sandboxed_python("print(sum([1, 2, 3, 4]))")
    assert ok_res["ok"] is True
    assert ok_res["stdout"].strip() == "10"

    blocked_res = ptc.run_sandboxed_python("import subprocess\nprint('bad')")
    assert blocked_res["ok"] is False
    assert blocked_res.get("blocked") is True

    write_blocked = ptc.run_sandboxed_python("open('evil.txt', 'w').write('x')")
    assert write_blocked["ok"] is False
    assert write_blocked.get("blocked") is True


def test_pro_lsp_bridge_diagnostics_and_goto():
    if pro_bridge.is_pro_disabled():
        pytest.skip("Pro disabilitato in modalità Core-only")
    lsp = pytest.importorskip("lsp_bridge")
    diag = lsp.handle_lsp_action("diagnostics", str(BACKEND_DIR / "pro_bridge.py"), workspace_root=str(BACKEND_DIR))
    assert diag["ok"] is True
    assert diag["count"] == 0

    defs = lsp.handle_lsp_action(
        "goto_definition",
        str(BACKEND_DIR / "pro_bridge.py"),
        symbol="get_capability",
        workspace_root=str(BACKEND_DIR),
    )
    assert defs["ok"] is True
    assert len(defs["definitions"]) >= 1


def test_pro_extensions_hierarchical_md_and_delta():
    if pro_bridge.is_pro_disabled():
        pytest.skip("Pro disabilitato in modalità Core-only")
    ext = pytest.importorskip("extensions_engine")
    with tempfile.TemporaryDirectory() as td:
        p = Path(td)
        (p / "CLAUDE.md").write_text("# Regola Claude\nUsa sempre test automatici.\n", encoding="utf-8")
        (p / "OMNILOCAL.md").write_text("# Regola Omni\nPreferisci risposte concise.\n", encoding="utf-8")
        prompt = ext.build_rules_prompt(workspace_dir=str(p))
        assert "CLAUDE.md" in prompt
        assert "OMNILOCAL.md" in prompt
        # Prima chiamata inizializza snapshot; seconda senza modifiche -> delta vuoto
        assert ext.refresh_rules_delta(workspace_dir=str(p), session_key="test_delta_sess") == ""
        assert ext.refresh_rules_delta(workspace_dir=str(p), session_key="test_delta_sess") == ""


def test_cad_pro_build3d_pcb_spice_and_core_lock():
    if pro_bridge.is_pro_disabled():
        # In Core-only mode, CAD capability MUST be locked and tool must fail cleanly with Pro notice
        assert pro_bridge.get_capability("cad", "features.cad.service") is None
        core_res = asyncio.run(pc_agent.execute_tool("cad_build_3d", {"slug": "x", "code": "result = None"}))
        assert "OmniLocal Pro" in core_res
        return

    cad_svc = pytest.importorskip("features.cad.service")
    st = cad_svc.get_cad_engines_status()
    assert st["engines"]["build123d"]["available"] is True

    # 1. Real 3D B-Rep build -> .STEP + .STL + metrics
    res3d = cad_svc.build_3d_parametric(
        slug="_test_cube_pro",
        name="Test Cube",
        code="from build123d import *\nresult = Box(20, 10, 5)\n",
        material="PLA",
        export_step=True,
        export_stl=True,
    )
    try:
        assert res3d["ok"] is True
        assert res3d["metrics"]["bbox_mm"] == [20.0, 10.0, 5.0]
        assert res3d["metrics"]["volume_mm3"] == pytest.approx(1000.0, rel=1e-2)
        assert res3d["metrics"]["is_valid"] is True
        slug3d = res3d["slug"]
        step_file = cad_svc.resolve_project_file(slug3d, f"{slug3d}.step")
        assert step_file is not None and step_file.is_file()
        chk = cad_svc.check_step_file(str(step_file))
        assert chk["ok"] is True and chk["is_valid"] is True
    finally:
        cad_svc.delete_cad_project(res3d.get("slug") or "_test_cube_pro")

    # 2. KiCad PCB generation + ERC
    pcb_res = cad_svc.generate_pcb_project(
        "_test_pcb_pro",
        {
            "title": "Test Divider",
            "board_mm": [30, 20],
            "layers": 2,
            "components": [
                {"ref": "R1", "value": "10k", "footprint": "R_0805", "x": 10, "y": 10},
                {"ref": "R2", "value": "10k", "footprint": "R_0805", "x": 20, "y": 10},
            ],
            "nets": [
                {"name": "VIN", "nodes": ["R1.1", "R2.2"]},
                {"name": "GND", "nodes": ["R1.2", "R2.1"]},
            ],
        },
    )
    try:
        assert pcb_res["ok"] is True
        assert pcb_res["metrics"]["erc_passed"] is True
        assert any(f["ext"] == ".kicad_sch" for f in pcb_res["files"])
        assert any(f["ext"] == ".kicad_pcb" for f in pcb_res["files"])
        assert any(f["ext"] == ".cir" for f in pcb_res["files"])
    finally:
        cad_svc.delete_cad_project("_test_pcb_pro")

    # 3. Analytical electronics calc
    calc = cad_svc.run_spice_or_electronics_calc(mode="calc", calc_type="voltage_divider", params={"vin": 10, "r1_ohm": 1000, "r2_ohm": 1000})
    assert calc["ok"] is True and calc["vout_v"] == 5.0


def test_fusion_and_cad_prompts_route_to_pc_agent_and_never_hijacked_to_casa():
    import pc_agent_intent
    from routers import chat as chat_router

    prompts = [
        "Controlla Fusion 360 con fusion_status, poi usa fusion_run_script per creare nel documento aperto una piastra 60x40x6 mm con 4 fori M4.",
        "Crea in Fusion 360 un portatelefono da scrivania inclinato a 65 gradi",
        "Progetta un case in stampa 3d con fori M3",
    ]
    for p in prompts:
        assert pc_agent_intent.has_cad_or_fusion_intent(p) is True
        assert pc_agent_intent.classify_intent(p, agent_mode_enabled=True, web_search_enabled=True) == "pc_agent"
        prof, _ = chat_router._resolve_turn_persona(p, p, "default", has_slash=False, has_project=False, owner_id="default")
        assert prof.get("id") == "default"


def test_pro_fusion360_mcp_stdio_and_addin_installer(tmp_path):
    if pro_bridge.is_pro_disabled():
        pytest.skip("Pro disabilitato in modalità Core-only")
    fb = pytest.importorskip("features.cad.fusion_bridge")

    # 1. Installa Add-In in cartella temporanea e verifica manifest, script, bridge_config.json e pacchetto ZIP
    inst = fb.install_fusion_addin(target_dir=tmp_path / "OmniLocalFusionBridge")
    assert inst["ok"] is True
    assert (tmp_path / "OmniLocalFusionBridge" / "OmniLocalFusionBridge.py").is_file()
    assert (tmp_path / "OmniLocalFusionBridge" / "OmniLocalFusionBridge.manifest").is_file()
    cfg = json.loads((tmp_path / "OmniLocalFusionBridge" / "bridge_config.json").read_text(encoding="utf-8"))
    assert cfg["port"] == 9099 and cfg["token"]

    import io as _io, zipfile as _zf
    zip_raw = fb.build_fusion_setup_zip_bytes()
    with _zf.ZipFile(_io.BytesIO(zip_raw)) as zf:
        names = set(zf.namelist())
        assert "OmniLocalFusionBridge/OmniLocalFusionBridge.py" in names
        assert "OmniLocalFusionBridge/OmniLocalFusionBridge.manifest" in names
        assert "OmniLocalFusionBridge/bridge_config.json" in names
        assert "Install_On_This_PC.bat" in names
        assert "Install_On_Mac.command" in names
        assert "README.txt" in names
        zcfg = json.loads(zf.read("OmniLocalFusionBridge/bridge_config.json").decode("utf-8"))
        assert zcfg["host"] == "0.0.0.0" and zcfg["token"] == cfg["token"] and zcfg.get("omnilocal_url")
        addin_src = zf.read("OmniLocalFusionBridge/OmniLocalFusionBridge.py").decode("utf-8")
        assert "OmniLocalChatPalette" in addin_src and "auto_invoked_run" in addin_src

    # 1c. Strict real FEA & Blender engine detection (never fabricates stress values when missing)
    far = pytest.importorskip("features.cad.fea_and_render")
    eng = far.detect_fea_and_render_engines()
    assert set(eng.keys()) == {"gmsh", "calculix", "blender"}
    if not (eng["gmsh"]["available"] and eng["calculix"]["available"]):
        fea_res = far.run_calculix_fea("nonexistent_slug")
        assert fea_res["ok"] is False and fea_res.get("strict_real_solve") is True and fea_res.get("missing_engines")

    # 1b. Verifica cad_fetch_datasheet (Arduino UNO verified spec) e 3D printer config + approval gate
    pad = pytest.importorskip("features.cad.print_and_datasheet")
    ref = pad._match_verified_reference("Arduino UNO R3 case")
    assert ref is not None and ref["pcb_mm"][:2] == [68.6, 53.3]
    p_st = pad.get_printer_config()
    assert "anycubic_slicer" in p_st["slicers"] and "orcaslicer" in p_st["slicers"]
    assert pc_agent._requires_human_approval("cad_slice_or_print", {"slug": "x", "action": "upload_and_print"}) is True
    assert pc_agent._requires_human_approval("cad_slice_or_print", {"slug": "x", "action": "open_slicer"}) is False

    # 2. Avvia un mock HTTP locale identico all'Add-In Fusion e testa il Server MCP vero via stdio
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    class _MockFusionHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_GET(self):
            body = json.dumps({
                "ok": True,
                "bridge_version": "1.0.0",
                "fusion_version": "2.0.mock",
                "document_name": "NemaBracket v1",
                "has_active_design": True,
                "bodies_count": 1,
                "parameters_count": 2,
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            length = int(self.headers.get("Content-Length") or "0")
            req = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            body = json.dumps({"ok": True, "echo": req, "changed": [{"name": "wall", "new_expression": "3.0 mm"}]}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    httpd = HTTPServer(("127.0.0.1", 0), _MockFusionHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()

    async def _run_mcp_roundtrip():
        env = dict(os.environ)
        env["OMNILOCAL_FUSION_URL"] = f"http://127.0.0.1:{port}"
        params = StdioServerParameters(
            command=fb._python_exe_for_mcp(),
            args=[str(fb.MCP_SERVER_SCRIPT)],
            env=env,
        )
        async with stdio_client(params) as (read_stream, write_stream):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                tools_resp = await session.list_tools()
                names = {tool.name for tool in tools_resp.tools}
                assert {
                    "fusion_status",
                    "fusion_get_document_info",
                    "fusion_import_step",
                    "fusion_update_parameters",
                    "fusion_export_document",
                    "fusion_capture_viewport",
                    "fusion_run_script",
                }.issubset(names)

                st_res = await session.call_tool("fusion_status", {})
                st_txt = st_res.content[0].text
                st_json = json.loads(st_txt)
                assert st_json["ok"] is True
                assert st_json["document_name"] == "NemaBracket v1"

                upd_res = await session.call_tool("fusion_update_parameters", {"parameters": {"wall": "3.0 mm"}})
                upd_json = json.loads(upd_res.content[0].text)
                assert upd_json["ok"] is True
                assert upd_json["changed"][0]["new_expression"] == "3.0 mm"

    try:
        asyncio.run(_run_mcp_roundtrip())
    finally:
        httpd.shutdown()
        httpd.server_close()


def test_pro_skill_packs_research_tools_and_cad_4view_preview():
    if pro_bridge.is_pro_disabled():
        # Core-only mode must cleanly lock both research & CAD preview tools
        r1 = asyncio.run(pc_agent.execute_tool("research_search_papers", {"query": "transformer"}))
        r2 = asyncio.run(pc_agent.execute_tool("cad_render_preview", {"slug": "test"}))
        assert "OmniLocal Pro" in r1 and "OmniLocal Pro" in r2
        return

    ext = pytest.importorskip("extensions_engine")
    pack_dirs = {p.get("dir") for p in ext.STARTER_PLUGINS}
    expected_packs = {
        "hardware-cad-pack",
        "senior-dev-qa-pack",
        "science-research-pack",
        "design-brand-pack",
        "automation-workflow-pack",
    }
    assert expected_packs.issubset(pack_dirs)
    total_pro_skills = sum(len(p.get("skills") or []) for p in ext.STARTER_PLUGINS if p.get("dir") in expected_packs)
    assert total_pro_skills >= 18

    # Verify 4-view PNG preview renderer produces a real PNG on a freshly built STL
    cad_svc = pytest.importorskip("features.cad.service")
    pad = pytest.importorskip("features.cad.print_and_datasheet")
    built = cad_svc.build_3d_parametric(
        slug="_test_preview_4v",
        name="Preview Cube",
        code="from build123d import *\nresult = Box(30, 20, 10)\n",
        material="PLA",
        export_step=False,
        export_stl=True,
    )
    try:
        assert built["ok"] is True
        slug = built["slug"]
        prev = pad.render_cad_preview_png(slug)
        assert prev["ok"] is True
        assert prev["triangles"] >= 12 and prev["size_bytes"] > 1000
        png_file = cad_svc.resolve_project_file(slug, "preview_4view.png")
        assert png_file is not None and png_file.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    finally:
        cad_svc.delete_cad_project(built.get("slug") or "_test_preview_4v")



