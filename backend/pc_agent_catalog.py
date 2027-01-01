"""
OmniLocal AI - Catalogo strumenti e slash commands del PC Agent (estratto da pc_agent.py).
Contiene solo dati (schema function-calling AGENT_TOOLS, SLASH_COMMANDS) e i due
helper di risoluzione senza dipendenze dal runtime dell'agente.
"""
import re
from typing import Any, Dict, List, Optional, Tuple


AGENT_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "read_skill",
            "description": "Load the full instructions of an available Skill (SKILL.md) on demand when the user's request matches one of the skills listed in the prompt.",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "Exact skill name from the Skills index (e.g. 'daily-briefing', 'code-review-checklist').",
                    }
                },
                "required": ["name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_system_info",
            "description": "Inspect the host machine's OS, shell, hardware CPU/drives, available developer CLIs, and connected Android ADB devices.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_dir",
            "description": "List files and subdirectories in any folder on the host computer (supports absolute paths, ~, and relative workspace paths).",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Directory path (default '.').",
                    }
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read a line range from any text or code file on the host computer.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path to read."},
                    "start_line": {"type": "integer", "description": "1-based start line (default 1)."},
                    "end_line": {"type": "integer", "description": "1-based inclusive end line (default 200)."},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "grep_search",
            "description": "Search for a text or regex pattern across files in a directory.",
            "parameters": {
                "type": "object",
                "properties": {
                    "pattern": {"type": "string", "description": "Regex or text pattern to find."},
                    "path": {"type": "string", "description": "Directory or file path (default '.')."},
                    "glob": {"type": "string", "description": "Optional filename filter e.g. '*.py' or '*.tsx'."},
                    "max_results": {"type": "integer", "description": "Max matches to return (default 40)."},
                },
                "required": ["pattern"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Create, overwrite, or append to a file on the host computer. For long files (>120 lines), write the first chunk with append=false and subsequent chunks with append=true to avoid truncated JSON tool calls.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Destination file path."},
                    "content": {"type": "string", "description": "Text content to write or append."},
                    "append": {"type": "boolean", "description": "If true, append content to the end of the file instead of overwriting (default false)."},
                },
                "required": ["path", "content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "edit_file",
            "description": "Replace a unique exact block of text inside an existing file.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Existing file path."},
                    "target": {"type": "string", "description": "Exact existing text block (must occur once)."},
                    "replacement": {"type": "string", "description": "Replacement text block."},
                },
                "required": ["path", "target", "replacement"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_path",
            "description": "Delete a file or directory on the host computer.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Target file or directory path to delete."},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "make_dir",
            "description": "Create a directory (including parent directories) on the host computer (100% local, safe).",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Absolute or relative directory path to create."},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "rename_file",
            "description": "Safely rename or move a local file without deleting anything (refuses to overwrite unless overwrite=true).",
            "parameters": {
                "type": "object",
                "properties": {
                    "src_path": {"type": "string", "description": "Existing file path."},
                    "dst_path": {"type": "string", "description": "New filename (keeps same folder) or full destination path."},
                    "overwrite": {"type": "boolean", "description": "Allow replacing an existing file at destination (default false)."},
                },
                "required": ["src_path", "dst_path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_pdf_text",
            "description": "Extract text locally from a PDF document using pypdf (100% offline). Returns a notice if the PDF is scanned/image-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Path to the PDF file."},
                    "start_page": {"type": "integer", "description": "1-based start page (default 1)."},
                    "max_pages": {"type": "integer", "description": "Max pages to read (default 15, max 40)."},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "extract_documents",
            "description": "Batch-extract all PDFs (pypdf) and scanned images (Windows OCR it-IT) in a local folder 100% offline, mathematically checking numeric lab reference ranges, detecting duplicates, writing extracted_reports.json, and returning a compact verified digest.",
            "parameters": {
                "type": "object",
                "properties": {
                    "folder": {"type": "string", "description": "Absolute path to folder containing PDF/JPG/PNG files."},
                    "out_json": {"type": "string", "description": "Optional output JSON path (defaults to parent/extracted_reports.json)."},
                    "lang": {"type": "string", "description": "OCR language tag (default 'it-IT')."},
                },
                "required": ["folder"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_command",
            "description": "Execute a shell command (PowerShell on Windows, bash/sh on Linux/macOS) to inspect processes, apps, USB/ADB phones, git, tests, packages, or system configuration.",
            "parameters": {
                "type": "object",
                "properties": {
                    "command": {"type": "string", "description": "Shell command to execute."},
                    "cwd": {"type": "string", "description": "Optional working directory."},
                    "timeout_sec": {"type": "integer", "description": "Timeout in seconds (default 60, max 150)."},
                    "background": {"type": "boolean", "description": "Set true for long-running servers, watchers, or builds to run asynchronously in background and inspect via manage_task."},
                    "persistent": {"type": "boolean", "description": "Set true to preserve working directory (cd) and environment variables across calls in the same chat session."},
                },
                "required": ["command"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "manage_task",
            "description": "Inspect or stop asynchronous background tasks started with run_command(background=true).",
            "parameters": {
                "type": "object",
                "properties": {
                    "action": {"type": "string", "enum": ["list", "status", "kill"], "description": "Action to perform."},
                    "task_id": {"type": "string", "description": "Task identifier (e.g. 'bg_1'), required for status/kill."},
                },
                "required": ["action"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_steps",
            "description": "Publish and update a live progress checklist shown to the user in OmniLocal chat. Use it for ANY task requiring 2+ concrete actions: call it before starting, resend the full steps array at each status change, and finish with all steps done or failed before the final answer.",
            "parameters": {
                "type": "object",
                "properties": {
                    "steps": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "title": {"type": "string"},
                                "status": {"type": "string", "enum": ["pending", "in_progress", "done", "failed"]},
                            },
                            "required": ["title", "status"],
                        },
                    }
                },
                "required": ["steps"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "network_security_audit",
            "description": "Cross-platform security audit: listening TCP ports, exposed interfaces, OS firewall status, Tailscale Serve/Funnel exposure, and OmniLocal auth posture.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Search public internet websites via DuckDuckGo for real-time news, crypto/stock prices, current events, or documentation.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Concise web search query (always include current year e.g. 2026 for recent news/prices)."}
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fetch_url",
            "description": "Fetch live text or JSON from an HTTP/HTTPS URL (news article, docs page, or public API like CoinGecko).",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {"type": "string", "description": "Full http:// or https:// URL to fetch."}
                },
                "required": ["url"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "browser_inspect",
            "description": "Render any webpage URL (http/https) or local workspace HTML file in a real headless Chromium browser to capture a PNG screenshot (shown directly in OmniLocal chat), read rendered text, and detect real JavaScript console errors or uncaught exceptions.",
            "parameters": {
                "type": "object",
                "properties": {
                    "target": {"type": "string", "description": "http(s) URL or local workspace HTML path (e.g. 'scratch/sistema_solare/index.html')."},
                    "width": {"type": "integer", "description": "Viewport width in px (default 1280)."},
                    "height": {"type": "integer", "description": "Viewport height in px (default 760)."},
                    "wait_ms": {"type": "integer", "description": "Wait duration after navigation in ms (default 1200)."},
                    "save_screenshot": {"type": "boolean", "description": "Save a PNG screenshot under scratch/_previews/ (default true)."},
                    "actions": {
                        "type": "array",
                        "description": "Optional sequence of interactive browser actions executed in the same CDP session after page load.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "type": {"type": "string", "enum": ["click", "fill", "wait", "scroll", "press", "assert_text"]},
                                "selector": {"type": "string", "description": "CSS selector for click/fill."},
                                "text": {"type": "string", "description": "Text to type (fill), text to match (click fallback / assert_text)."},
                                "key": {"type": "string", "description": "Key name for press (e.g. Enter, Escape, Tab)."},
                                "ms": {"type": "integer", "description": "Milliseconds for wait (max 5000)."},
                                "y": {"type": "integer", "description": "Vertical scroll delta or position in px."},
                            },
                            "required": ["type"],
                        },
                    },
                },
                "required": ["target"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "ocr_image",
            "description": "Extract readable text from an image/screenshot file (PNG/JPG/WebP) using zero-VRAM system OCR.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Path to the image file (e.g. 'scratch/_uploads/...png')."}
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "vision_describe",
            "description": "Visually inspect and describe any photo, landscape, chart, diagram, object, or UI image using the local Qwen3-VL-2B Vision Sidecar.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Path to the image file (e.g. 'scratch/_uploads/...jpg')."},
                    "question": {"type": "string", "description": "Optional specific visual question about the image."},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "computer_control",
            "description": "Autonomous real computer-use on this Windows PC: captures its OWN live screenshots (never ask the user for screenshots), sees them with the active vision-capable model, and performs real mouse/keyboard actions in a observe-decide-act-verify loop. Use for GUI tasks: open and draw in MS Paint, click/type in apps, browse a visible UI, etc. Supports generic reference material (image, PDF, DOCX/PPTX/XLSX, text/code/CSV/JSON, audio transcription, URL, data URL or inline text) via 'references', so it can draw from a painting photo, follow a document, replicate a UI, etc. Requires explicit user approval at start; the user can stop anytime with Ctrl+Alt+Q or by creating scratch/computer_agent/STOP.",
            "parameters": {
                "type": "object",
                "properties": {
                    "goal": {
                        "type": "string",
                        "description": "Concrete visual goal in natural language, e.g. 'Apri Paint, massimizza e disegna un ritratto astratto stile Picasso con piu colori; salva il risultato'.",
                    },
                    "references": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Optional generic reference material for the task. Each entry can be: a local file path (absolute/relative, or a filename from scratch/_uploads) such as an image, PDF, DOCX/PPTX/XLSX, TXT/MD/CSV/JSON/code, audio (transcribed with Whisper if ready); an http(s) URL; a data URL; or plain inline text. Examples: ['scratch/_uploads/mondrian.jpg'] or ['C:\\\\docs\\\\brief.pdf', 'usa colori caldi']. Max 8 items, max 3 images.",
                    },
                    "max_steps": {
                        "type": "integer",
                        "description": "Max observe-decide-act steps (default 30, max 80).",
                    },
                    "max_seconds": {
                        "type": "integer",
                        "description": "Time budget in seconds (default 240, max 600).",
                    },
                },
                "required": ["goal"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delegate_subagent",
            "description": "Spawn a specialized sub-agent with its own clean context and full PC/network tools (up to 4 autonomous steps) to investigate or execute a distinct sub-task and return a verified summary.",
            "parameters": {
                "type": "object",
                "properties": {
                    "role": {
                        "type": "string",
                        "description": "Specialist role title, e.g. 'Security Auditor', 'Code Researcher', 'SysAdmin', 'Verifier'.",
                    },
                    "task": {
                        "type": "string",
                        "description": "Clear, concrete task assignment and what the sub-agent should return.",
                    },
                },
                "required": ["role", "task"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "ask_agent",
            "description": "Consult another custom agent (by name or id) and receive its answer. The exchange is recorded in the inter-agent history visible to the user. Use it when another agent's expertise or memory is needed for the current task.",
            "parameters": {
                "type": "object",
                "properties": {
                    "agent": {
                        "type": "string",
                        "description": "Target agent name or id (as listed in the system prompt).",
                    },
                    "message": {
                        "type": "string",
                        "description": "Question or request to send to the other agent (what you need from it).",
                    },
                },
                "required": ["agent", "message"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "save_memory",
            "description": "Persist a durable fact, user preference, project architecture note, or decision into global long-term memory so it is remembered across ALL future chats and projects.",
            "parameters": {
                "type": "object",
                "properties": {
                    "content": {"type": "string", "description": "Concise self-contained fact to remember permanently."},
                    "category": {"type": "string", "enum": ["identity", "preference", "project", "fact", "rule"], "description": "Memory category."},
                    "scope": {"type": "string", "enum": ["global", "project"], "description": "'global' shares across all chats and projects; 'project' tags a project."},
                    "importance": {"type": "integer", "description": "1 (low) to 5 (critical permanent identity/rule)."},
                    "keywords": {"type": "string", "description": "Optional search keywords."},
                },
                "required": ["content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_memory",
            "description": "Search persistent long-term memory and recent session summaries across ALL past chats and projects.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Topic, keyword, project name, or concept to recall."}
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "forget_memory",
            "description": "Delete memories matching a keyword or phrase when the user asks to forget or update old info.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Keyword or phrase to remove from long-term memory."}
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "email_list_messages",
            "description": "List or search recent emails from configured local IMAP accounts (returns UID, subject, sender, date, unread flag).",
            "parameters": {
                "type": "object",
                "properties": {
                    "folder": {"type": "string", "description": "IMAP folder name (default 'INBOX')."},
                    "query": {"type": "string", "description": "Optional text filter across subject, sender, or body."},
                    "unread_only": {"type": "boolean", "description": "If true, list only unread messages."},
                    "limit": {"type": "integer", "description": "Max messages to return (default 15, max 40)."},
                    "account_id": {"type": "string", "description": "Optional specific email account ID."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "email_read_message",
            "description": "Read the full decoded text body and attachments list of an email by its UID.",
            "parameters": {
                "type": "object",
                "properties": {
                    "uid": {"type": "string", "description": "IMAP UID returned by email_list_messages."},
                    "folder": {"type": "string", "description": "IMAP folder (default 'INBOX')."},
                    "account_id": {"type": "string", "description": "Optional specific email account ID."},
                },
                "required": ["uid"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "email_send_message",
            "description": "Send an email via configured local SMTP account (always requires explicit user approval before sending).",
            "parameters": {
                "type": "object",
                "properties": {
                    "to": {"type": "string", "description": "Recipient email address."},
                    "subject": {"type": "string", "description": "Email subject."},
                    "body": {"type": "string", "description": "Plain text email body."},
                    "cc": {"type": "string", "description": "Optional CC recipient."},
                    "account_id": {"type": "string", "description": "Optional specific sender account ID."},
                },
                "required": ["to", "subject", "body"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "health_get_summary",
            "description": "Get aggregated Samsung Health / Android Health Connect biometrics summary (steps, sleep duration, heart rate, weight, workouts, SpO2) for the past N days.",
            "parameters": {
                "type": "object",
                "properties": {
                    "days": {"type": "integer", "description": "Number of days to aggregate (default 30, max 365)."}
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "health_query_metrics",
            "description": "Query detailed timestamped health/fitness records (steps, sleep, heart_rate, weight, workout, spo2, blood_pressure) from local storage.",
            "parameters": {
                "type": "object",
                "properties": {
                    "metric_type": {
                        "type": "string",
                        "description": "Optional metric filter: steps, sleep, heart_rate, weight, workout, spo2, blood_pressure, calories.",
                    },
                    "days": {"type": "integer", "description": "Lookback window in days (default 14)."},
                    "limit": {"type": "integer", "description": "Max records to return (default 40)."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "health_log_metric",
            "description": "Quickly log a manual health entry from chat or voice (e.g., hydration in ml, weight in kg, body_fat %, blood_pressure '120/78', or symptom/note).",
            "parameters": {
                "type": "object",
                "properties": {
                    "metric_type": {
                        "type": "string",
                        "description": "One of: hydration, weight, body_fat, blood_pressure, symptom, other.",
                    },
                    "value_num": {"type": "number", "description": "Numeric value (e.g. 500 for hydration ml, 77.4 for weight kg)."},
                    "value_text": {"type": "string", "description": "Text value (e.g. '120/78' for blood_pressure or symptom description)."},
                    "unit": {"type": "string", "description": "Optional unit (ml, kg, %, mmHg)."},
                    "notes": {"type": "string", "description": "Optional context note."},
                },
                "required": ["metric_type"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "worldfin_overview",
            "description": "Read-only overview from the local WorldFin quantitative terminal (health, paper portfolio, watchlists, dashboard summary, momentum state).",
            "parameters": {
                "type": "object",
                "properties": {},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "worldfin_analyze_ticker",
            "description": "Query WorldFin in read-only mode for a stock/ETF/crypto ticker (quote, fairvalue, ratios, solidity, forecast, smc, seasonality, news).",
            "parameters": {
                "type": "object",
                "properties": {
                    "symbol": {"type": "string", "description": "Ticker symbol (e.g. AAPL, NVDA, BTC-USD)."},
                    "sections": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Optional subset of: quote, fairvalue, ratios, solidity, forecast, smc, seasonality, news.",
                    },
                },
                "required": ["symbol"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calendar_delete_event",
            "description": "Delete an event by ID from the user's local Omniko Calendar.",
            "parameters": {
                "type": "object",
                "properties": {
                    "event_id": {"type": "string", "description": "Event ID (e.g. 'evt_...')."},
                },
                "required": ["event_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "journal_add_note",
            "description": "Save a quick idea, note, or personal reflection into the user's local Omniko Journal & Ideas notebook.",
            "parameters": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "description": "One of: idea, note, reflection (default 'idea')."},
                    "title": {"type": "string", "description": "Optional short title."},
                    "content": {"type": "string", "description": "Note or idea content."},
                    "tags": {"type": "array", "items": {"type": "string"}, "description": "Optional tags (e.g. ['idea', 'progetto'])."},
                },
                "required": ["content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "google_calendar_list_events",
            "description": "List upcoming events from connected Google Calendar (title, start/end time, location, description).",
            "parameters": {
                "type": "object",
                "properties": {
                    "days_ahead": {"type": "integer", "description": "Number of days ahead to check (default 7, max 180)."},
                    "max_results": {"type": "integer", "description": "Max events to return (default 20)."},
                    "query": {"type": "string", "description": "Optional text search across event title/description."},
                    "account_id": {"type": "string", "description": "Optional specific Google account ID."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "google_calendar_create_event",
            "description": "Create an event in the connected Google Calendar (always requires explicit user approval before writing).",
            "parameters": {
                "type": "object",
                "properties": {
                    "summary": {"type": "string", "description": "Event title."},
                    "start_iso": {"type": "string", "description": "Start ISO timestamp e.g. '2026-12-16T15:00:00+01:00' or all-day 'YYYY-MM-DD'."},
                    "end_iso": {"type": "string", "description": "Optional end ISO timestamp (defaults to +1h)."},
                    "description": {"type": "string", "description": "Optional event notes."},
                    "location": {"type": "string", "description": "Optional location."},
                    "account_id": {"type": "string", "description": "Optional specific Google account ID."},
                },
                "required": ["summary", "start_iso"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "pantry_list",
            "description": "List pantry/household stock items with quantities, units, thresholds, expiry and status (ok/low/out/expiring/expired). Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Optional text filter on name, category or location."},
                    "low_only": {"type": "boolean", "description": "If true, only items that are low, out of stock or expired."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "pantry_low_stock",
            "description": "Return pantry alerts: low/out-of-stock items and products expiring within a horizon. Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "days": {"type": "integer", "description": "Expiry horizon in days (default 5)."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "pantry_add",
            "description": "Add stock to a pantry item (merges by name+unit). NEVER modifies quantities without explicit user confirmation: call first without confirmed to get a preview, show it, then call again with confirmed=true only after the user agrees.",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Item name, e.g. 'Latte'."},
                    "quantity": {"type": "number", "description": "Quantity to add (default 1)."},
                    "unit": {"type": "string", "description": "Unit, e.g. pz, g, ml, confezioni."},
                    "category": {"type": "string", "description": "Category such as Alimentari, Casa, Igiene, Bevande, Altro."},
                    "min_threshold": {"type": "number", "description": "Optional minimum stock threshold."},
                    "expires_on": {"type": "string", "description": "Optional expiry date YYYY-MM-DD."},
                    "location": {"type": "string", "description": "Optional storage location (dispensa, frigo, freezer)."},
                    "note": {"type": "string", "description": "Optional note."},
                    "confirmed": {"type": "boolean", "description": "Set true ONLY after explicit user confirmation."},
                },
                "required": ["name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "pantry_consume",
            "description": "Consume/remove quantity from a pantry item by item_id or name. NEVER changes stock without explicit user confirmation: first call without confirmed to get a preview, show it, then call again with confirmed=true only after the user agrees.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item_id": {"type": "string", "description": "Pantry item id (preferred)."},
                    "name": {"type": "string", "description": "Item name if item_id is unknown."},
                    "quantity": {"type": "number", "description": "Quantity consumed."},
                    "unit": {"type": "string", "description": "Optional unit check/override."},
                    "note": {"type": "string", "description": "Optional reason/note."},
                    "confirmed": {"type": "boolean", "description": "Set true ONLY after explicit user confirmation."},
                },
                "required": ["quantity"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "pantry_update",
            "description": "Update an item's threshold, expiry, location, category, note or rename it. Requires explicit user confirmation: preview first without confirmed, then call with confirmed=true.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item_id": {"type": "string", "description": "Pantry item id (preferred)."},
                    "name": {"type": "string", "description": "Item name if item_id is unknown."},
                    "replacement_name": {"type": "string", "description": "New name if renaming."},
                    "quantity": {"type": "number", "description": "New quantity (optional)."},
                    "unit": {"type": "string", "description": "New unit (optional)."},
                    "category": {"type": "string", "description": "New category (optional)."},
                    "min_threshold": {"type": "number", "description": "New minimum threshold."},
                    "expires_on": {"type": "string", "description": "Expiry date YYYY-MM-DD."},
                    "location": {"type": "string", "description": "Storage location."},
                    "note": {"type": "string", "description": "Note."},
                    "confirmed": {"type": "boolean", "description": "Set true ONLY after explicit user confirmation."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "program_factory_create",
            "description": "App Factory: crea una nuova app web personale sotto programs/<slug>/ con un template statico sincronizzato con OmniLocal e la registra in Programmi. Usalo quando l'utente chiede di creare un'app o un programma fatto dall'AI. Dopo la creazione scrivi il codice con program_factory_write_files. L'app è subito disponibile su /apps/<slug>/.",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Nome breve dell'app (es. 'Spese casa')."},
                    "description": {"type": "string", "description": "Descrizione di cosa fa l'app."},
                    "slug": {"type": "string", "description": "Identificativo opzionale (a-z, 0-9, trattino)."},
                    "template": {"type": "string", "description": "Template iniziale: 'static' (default)."},
                },
                "required": ["name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "program_factory_write_files",
            "description": "App Factory: scrive o aggiorna file di testo dentro programs/<slug>/ (es. index.html, styles.css, app.js). Supporta sottocartelle. I file sono serviti subito su /apps/<slug>/; usa window.OmniApp.load()/save() per lo stato persistente condiviso con OmniLocal.",
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "Slug dell'app creata con program_factory_create."},
                    "files": {
                        "type": "object",
                        "description": "Mappa percorso relativo -> contenuto testuale completo. Es. {\"index.html\": \"<!doctype html>...\", \"app.js\": \"...\"}.",
                        "additionalProperties": {"type": "string"},
                    },
                },
                "required": ["slug", "files"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "program_factory_read_file",
            "description": "App Factory: legge un file di testo di un'app in programs/<slug>/ (es. per controllare o correggere il codice). Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "Slug dell'app."},
                    "path": {"type": "string", "description": "Percorso relativo, es. 'app.js'."},
                    "max_chars": {"type": "integer", "description": "Massimo caratteri restituiti (default 20000)."},
                },
                "required": ["slug", "path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "app_list",
            "description": "Elenca tutte le app web interne create in OmniLocal (App Factory) con slug, nome, descrizione e URL (/apps/<slug>/). Read-only.",
            "parameters": {
                "type": "object",
                "properties": {},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "app_state_get",
            "description": "Legge lo stato salvato di un'app interna (es. 'expense-tracker' o una app creata con App Factory). Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "app_id": {"type": "string", "description": "ID app, es. 'expense-tracker' o lo slug di App Factory."},
                    "max_chars": {"type": "integer", "description": "Massimo caratteri JSON restituiti (default 12000)."},
                },
                "required": ["app_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "app_state_set",
            "description": "Salva o aggiorna lo stato JSON condiviso di un'app interna creata con App Factory (/api/apps/<app_id>/state). Usalo per popolare o aggiornare dati nell'app (es. schede allenamento, piani, checklist) così appaiono subito nell'interfaccia dell'app. Con merge=true (default) preserva le altre chiavi già salvate dall'utente (es. massimali o storico).",
            "parameters": {
                "type": "object",
                "properties": {
                    "app_id": {"type": "string", "description": "Slug dell'app interna (es. trovato con app_list)."},
                    "state": {
                        "type": "object",
                        "description": "Oggetto JSON da salvare o unire nello stato dell'app.",
                    },
                    "merge": {
                        "type": "boolean",
                        "description": "Se true (default), unisce le chiavi con lo stato esistente senza cancellare altri dati salvati.",
                    },
                },
                "required": ["app_id", "state"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "expense_tracker_summary",
            "description": "Riepilogo finanziario personale dai dati dell'app interna Spese — Expense Tracker: entrate/spese del periodo, spese per categoria, budget mensili, saldi conti, andamento ultimi 6 mesi, investimenti e movimenti recenti. Usalo per consigli, report e analisi delle finanze dell'utente. Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "period": {"type": "string", "description": "Periodo: 'current' (mese corrente, default), 'YYYY-MM', 'YYYY', 'last-N' (ultimi N mesi, es. last-3), 'all'."},
                    "recent_limit": {"type": "integer", "description": "Quanti movimenti recenti includere (default 20, max 50)."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "expense_tracker_search_transactions",
            "description": "Cerca nei movimenti dell'app Spese — Expense Tracker per testo, categoria, conto, date e importo. Utile per verificare spese specifiche, merchant o abbonamenti. Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Testo da cercare nella descrizione o nota (es. 'Netflix')."},
                    "category": {"type": "string", "description": "Categoria (nome o id, es. 'Alimentari' o 'groceries')."},
                    "account": {"type": "string", "description": "Nome conto (es. Revolut)."},
                    "date_from": {"type": "string", "description": "Data inizio YYYY-MM-DD."},
                    "date_to": {"type": "string", "description": "Data fine YYYY-MM-DD."},
                    "min_amount": {"type": "number", "description": "Importo assoluto minimo."},
                    "max_amount": {"type": "number", "description": "Importo assoluto massimo."},
                    "limit": {"type": "integer", "description": "Numero massimo risultati (default 50, max 200)."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "shopping_add",
            "description": "Add an item to the shared shopping list (does not change pantry stock).",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Product to buy."},
                    "quantity": {"type": "number", "description": "Quantity (default 1)."},
                    "unit": {"type": "string", "description": "Unit (default pz)."},
                    "category": {"type": "string", "description": "Category."},
                    "note": {"type": "string", "description": "Optional note."},
                },
                "required": ["name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_omnilocal_guide",
            "description": "Load the official up-to-date OmniLocal AI features guide (OMNILOCAL_FEATURES_GUIDE.md) and live Core/Pro capability status. Use whenever the user asks what OmniLocal can do, how to use it better, available commands, tools, or tips.",
            "parameters": {
                "type": "object",
                "properties": {
                    "section": {"type": "string", "description": "Optional topic filter (e.g. 'comandi', 'mobile', 'pro', 'sampling')."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "apply_patch",
            "description": "Atomically apply multiple exact search/replace hunks across one or more files. Either all hunks validate and apply cleanly, or none are written.",
            "parameters": {
                "type": "object",
                "properties": {
                    "edits": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "path": {"type": "string", "description": "Target file path."},
                                "target": {"type": "string", "description": "Exact unique text to replace."},
                                "replacement": {"type": "string", "description": "Replacement text."},
                            },
                            "required": ["path", "target", "replacement"],
                        },
                    },
                },
                "required": ["edits"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_goal",
            "description": "Read the persistent session goal (/goal) for the current conversation.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "set_goal",
            "description": "Set or replace the persistent session goal (/goal) for the current conversation.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Concise goal title."},
                    "criteria": {"type": "string", "description": "Acceptance criteria / definition of done."},
                },
                "required": ["title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_goal",
            "description": "Update status or progress notes of the current session goal.",
            "parameters": {
                "type": "object",
                "properties": {
                    "status": {"type": "string", "enum": ["active", "paused", "completed", "cancelled"]},
                    "progress_note": {"type": "string", "description": "Brief verified progress update."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "present_deliverable",
            "description": "Register a concrete deliverable (modified file, generated report, build artifact) to display in the UI Deliverables card for this turn.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path or artifact identifier."},
                    "label": {"type": "string", "description": "Short human-readable label."},
                    "kind": {"type": "string", "enum": ["file", "report", "app", "image", "command"], "description": "Deliverable kind."},
                    "summary": {"type": "string", "description": "One-sentence summary of what changed or was produced."},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_conversations",
            "description": "Search past OmniLocal chat conversations by keyword or phrase to recover previous decisions, snippets, or context.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search keyword or phrase."},
                    "limit": {"type": "integer", "description": "Max matches (default 10)."},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_conversation_excerpt",
            "description": "Read a paginated excerpt of messages from a past conversation returned by search_conversations.",
            "parameters": {
                "type": "object",
                "properties": {
                    "conversation_id": {"type": "string", "description": "Conversation ID to inspect."},
                    "offset": {"type": "integer", "description": "Message index offset (default 0)."},
                    "limit": {"type": "integer", "description": "Number of messages to read (default 12)."},
                },
                "required": ["conversation_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "lsp",
            "description": "Code intelligence via LSP/AST bridge (Pro): goto_definition, find_references, hover, or diagnostics on Python/TypeScript/JS files.",
            "parameters": {
                "type": "object",
                "properties": {
                    "action": {"type": "string", "enum": ["goto_definition", "find_references", "hover", "diagnostics"]},
                    "path": {"type": "string", "description": "File path."},
                    "line": {"type": "integer", "description": "1-based line number."},
                    "symbol": {"type": "string", "description": "Optional symbol name."},
                },
                "required": ["action", "path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_code",
            "description": "Execute sandboxed read-only Python analysis code (PTC runtime, Pro) for fast data aggregation, JSON/CSV/math parsing without side effects.",
            "parameters": {
                "type": "object",
                "properties": {
                    "code": {"type": "string", "description": "Python snippet (read-only sandbox, stdout returned)."},
                    "timeout_sec": {"type": "integer", "description": "Execution timeout in seconds (default 8, max 20)."},
                },
                "required": ["code"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "schedule_create",
            "description": "Create a recurring (interval/cron) or one-shot scheduled task (Pro) that delivers results into a chat.",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Task name."},
                    "prompt": {"type": "string", "description": "Instruction or reminder text to run."},
                    "schedule_type": {"type": "string", "enum": ["interval", "cron", "once"]},
                    "interval_minutes": {"type": "integer", "description": "Interval in minutes (when schedule_type='interval')."},
                    "cron_expr": {"type": "string", "description": "5-field cron expression (when schedule_type='cron')."},
                    "run_at": {"type": "string", "description": "ISO datetime (when schedule_type='once')."},
                    "target_conv_id": {"type": "string", "description": "Optional destination conversation ID."},
                },
                "required": ["name", "prompt"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "schedule_list",
            "description": "List all scheduled tasks (Pro).",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "schedule_toggle",
            "description": "Enable or disable a scheduled task by ID (Pro).",
            "parameters": {
                "type": "object",
                "properties": {
                    "task_id": {"type": "string"},
                    "enabled": {"type": "boolean"},
                },
                "required": ["task_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "schedule_delete",
            "description": "Delete a scheduled task by ID (Pro).",
            "parameters": {
                "type": "object",
                "properties": {
                    "task_id": {"type": "string"},
                },
                "required": ["task_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "schedule_run_now",
            "description": "Trigger a scheduled task immediately (Pro).",
            "parameters": {
                "type": "object",
                "properties": {
                    "task_id": {"type": "string"},
                },
                "required": ["task_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "uia_inspect_window",
            "description": "Inspect the active Windows desktop window accessibility tree (buttons, inputs, bounds) via Windows UI Automation (Pro).",
            "parameters": {
                "type": "object",
                "properties": {
                    "window_title": {"type": "string", "description": "Optional substring of window title (defaults to foreground window)."},
                    "max_elements": {"type": "integer", "description": "Max controls to return (default 40)."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_build_3d",
            "description": "Build a real parametric 3D solid using Build123d / OpenCASCADE B-Rep kernel (Pro), exporting STEP, STL, and optional DXF plus exact bounding box, volume, mass, and manifold validation.",
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "Short project slug (e.g. 'case_esp32')."},
                    "name": {"type": "string", "description": "Human-readable part name."},
                    "code": {"type": "string", "description": "Python Build123d script assigning the final part to `result`."},
                    "material": {"type": "string", "description": "Material name for mass calculation (e.g. 'PLA', 'PETG', 'Alluminio 6061')."},
                    "export_step": {"type": "boolean", "description": "Export .STEP file (default true)."},
                    "export_stl": {"type": "boolean", "description": "Export .STL file (default true)."},
                    "export_dxf": {"type": "boolean", "description": "Export 2D outline .DXF (default false)."},
                },
                "required": ["slug", "code"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_check_step",
            "description": "Inspect and validate a .STEP/.STP CAD file with OpenCASCADE (Pro): bounding box, volume, surface area, B-Rep validity, and basic DFM warnings.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Path to .step/.stp file."},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "pcb_generate_kicad",
            "description": "Generate a KiCad schematic (.kicad_sch), PCB (.kicad_pcb), SPICE netlist (.cir), BOM CSV, and run ERC checks from a structured circuit specification (Pro).",
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "Project slug (e.g. 'ldo_3v3')."},
                    "spec": {
                        "type": "object",
                        "description": "Circuit spec with title, board_mm [w, h], layers, components [{ref, value, footprint, x, y}], nets [{name, nodes}].",
                    },
                },
                "required": ["slug", "spec"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "spice_run_sim",
            "description": "Run real Ngspice circuit simulation (when installed) or analytical first-principles electronics sizing (rc_filter, voltage_divider, led_resistor, buck_stage) (Pro).",
            "parameters": {
                "type": "object",
                "properties": {
                    "mode": {"type": "string", "enum": ["calc", "ngspice"]},
                    "netlist": {"type": "string", "description": "SPICE netlist text (for mode='ngspice')."},
                    "calc_type": {"type": "string", "enum": ["rc_filter", "voltage_divider", "led_resistor", "buck_stage"]},
                    "params": {"type": "object", "description": "Numeric parameters for analytical calculation."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_list_projects",
            "description": "List all generated 3D CAD and KiCad PCB projects in OmniLocal CAD Studio (Pro).",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_fetch_datasheet",
            "description": (
                "Search online for an official component mechanical datasheet (PDF or spec page), "
                "download the PDF locally, and extract verified mechanical dimensions (PCB size, mounting hole coordinates, "
                "connector cutouts) BEFORE writing 3D CAD code. Always call this first for commercial boards/parts "
                "(Arduino, ESP32, Raspberry Pi, NEMA motors, servos, sensors, connectors)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query_or_url": {
                        "type": "string",
                        "description": "Component name/search query (e.g. 'Arduino UNO R3 mechanical drawing') or direct PDF URL.",
                    },
                    "max_pages": {
                        "type": "integer",
                        "description": "Maximum PDF pages to inspect (default 12).",
                    },
                },
                "required": ["query_or_url"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_slice_or_print",
            "description": (
                "Send a generated 3D CAD project (.stl/.3mf/.step/.gcode) to the user's configured 3D slicer "
                "(Anycubic Slicer Next, OrcaSlicer, Bambu Studio, PrusaSlicer, Cura) or networked 3D printer "
                "(Moonraker/Klipper, OctoPrint, PrusaLink). Use action='open_slicer' for local slicing or "
                "'upload' / 'upload_and_print' (requires user confirmation) for network printers."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "CAD project slug (e.g. 'arduino_uno_case')."},
                    "action": {
                        "type": "string",
                        "enum": ["open_slicer", "upload", "upload_and_print"],
                        "description": "Default 'open_slicer'.",
                    },
                    "slicer_id": {
                        "type": "string",
                        "description": "Optional slicer id ('anycubic_slicer', 'orcaslicer', 'bambu_studio', 'prusaslicer', 'cura').",
                    },
                },
                "required": ["slug"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_render_preview",
            "description": (
                "Render a clean 2x2 multi-view engineering preview PNG (Isometric, Top, Front, Right) from a generated "
                "CAD project's STL file. Always use this instead of running shell matplotlib scripts."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "CAD project slug (e.g. 'riva_hull_150')."},
                },
                "required": ["slug"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_run_fea",
            "description": (
                "Run real linear-static structural FEA on a CAD project's .STEP file using Gmsh + CalculiX (ccx). "
                "Returns real max von Mises stress (MPa), max displacement (mm), and Safety Factor (never fabricated). "
                "Requires Gmsh and CalculiX installed on the host (OmniLocal Pro)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "CAD project slug."},
                    "load_n": {"type": "number", "description": "Applied static force in Newtons (default 50)."},
                    "load_axis": {"type": "string", "description": "Force axis/direction: +X, -X, +Y, -Y, +Z, -Z (default -Z)."},
                    "fixed_end": {"type": "string", "description": "Fixed boundary face: min_x|max_x|min_y|max_y|min_z|max_z."},
                    "load_end": {"type": "string", "description": "Loaded face: min_x|max_x|min_y|max_y|min_z|max_z."},
                    "material": {"type": "string", "description": "Material name (PLA, PETG, ABS, Nylon, Aluminum 6061, Steel 304)."},
                    "mesh_size_mm": {"type": "number", "description": "Max tetrahedral element size in mm (default 3.5)."},
                },
                "required": ["slug"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "cad_blender_render",
            "description": (
                "Render a photorealistic PBR studio PNG of a 3D CAD project using headless Blender Cycles "
                "with 3-point studio lighting (requires Blender installed; OmniLocal Pro)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "slug": {"type": "string", "description": "CAD project slug."},
                    "samples": {"type": "integer", "description": "Cycles render samples (16-256, default 48)."},
                },
                "required": ["slug"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "research_search_papers",
            "description": (
                "Search live scientific literature databases (arXiv, OpenAlex, PubMed) for peer-reviewed papers, "
                "preprints, DOIs, citation counts, and open-access PDF links (OmniLocal Pro)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search topic or keywords."},
                    "sources": {
                        "type": "array",
                        "items": {"type": "string", "enum": ["arxiv", "openalex", "pubmed"]},
                        "description": "Databases to query (default all three).",
                    },
                    "max_results": {"type": "integer", "description": "Max papers per source (1-10, default 5)."},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "research_fetch_paper_pdf",
            "description": (
                "Download an open-access scientific paper PDF (by direct PDF URL or arXiv ID such as '2310.06825') "
                "and extract structured page-numbered text for deep analysis (OmniLocal Pro)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "url_or_arxiv_id": {"type": "string", "description": "Direct PDF URL or arXiv ID."},
                    "max_pages": {"type": "integer", "description": "Max pages to extract (default 15, max 40)."},
                },
                "required": ["url_or_arxiv_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calendar_list",
            "description": "List local calendar events, reminders, and upcoming personal occasions (100% local SQLite). Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "start": {"type": "string", "description": "Optional start date/ISO filter (YYYY-MM-DD)."},
                    "end": {"type": "string", "description": "Optional end date/ISO filter (YYYY-MM-DD)."},
                    "days": {"type": "integer", "description": "Lookahead days for upcoming occasions (default 30)."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calendar_create_event",
            "description": "Create an event in the local SQLite calendar (100% local, works offline; always requires user approval).",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Event title."},
                    "start_at": {"type": "string", "description": "Start ISO timestamp or YYYY-MM-DD."},
                    "end_at": {"type": "string", "description": "Optional end ISO timestamp."},
                    "all_day": {"type": "boolean", "description": "True for all-day event."},
                    "category": {"type": "string", "description": "Category: work, fitness, music, social, formal, travel, errand, general."},
                    "location": {"type": "string", "description": "Optional location."},
                    "description": {"type": "string", "description": "Optional notes."},
                    "dress_code": {"type": "string", "description": "Optional dress code: casual, smart_casual, formal, sport, stage."},
                    "energy_cost": {"type": "integer", "description": "1 (low) to 5 (high)."},
                },
                "required": ["title", "start_at"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "wardrobe_list",
            "description": "List items in the local Smart Wardrobe inventory with category, warmth, and clean status. Read-only.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "wardrobe_suggest_outfit",
            "description": "Get deterministic daily outfit suggestions matched to weather, calendar events, and adaptive profile. Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "date": {"type": "string", "description": "Target date YYYY-MM-DD (default today)."},
                    "occasion": {"type": "string", "description": "Optional occasion or dress code (casual, smart_casual, formal, sport, stage)."},
                    "city": {"type": "string", "description": "Optional city override for weather."},
                    "lang": {"type": "string", "description": "Response language ('en' or 'it')."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "journal_summary",
            "description": "Read recent Daily Journal entries and today's non-GPS indirect signal indices (readiness, rhythm, load). Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "days": {"type": "integer", "description": "Lookback days (default 7, max 60)."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "briefing_today",
            "description": "Get or generate today's profile-adapted Morning Briefing (weather, outfit, agenda, energy budget, cascades). Read-only.",
            "parameters": {
                "type": "object",
                "properties": {
                    "lang": {"type": "string", "description": "Briefing language ('en' or 'it')."},
                    "city": {"type": "string", "description": "Optional city override."},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "profile_get",
            "description": "Inspect the active user's Adaptive Profile (archetype, custom roles, goals, signal weights, and UI manifest). Read-only.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
]


SLASH_COMMANDS: List[Dict[str, Any]] = [
    {
        "command": "plan",
        "title": "Planner & Architetto",
        "badge": "Pianifica",
        "description": "Ispeziona file e architettura, poi produce un piano operativo passo-passo prima di modificare.",
        "placeholder": "obiettivo o feature da progettare...",
        "default_prompt": "Analizza la struttura del progetto corrente e prepara un piano operativo dettagliato passo-passo.",
        "enable_web": False,
        "system_directive": (
            "[AGENTE ATTIVO: /plan - ARCHITETTO & PLANNER AUTONOMO]\n"
            "Operativita stile Antigravity:\n"
            "1. Esplora davvero il progetto e l'host con `list_dir`, `grep_search`, `read_file` e `get_system_info` (o `delegate_subagent` per analisi parallele su backend/frontend).\n"
            "2. Verifica file reali, simboli esatti, dipendenze e possibili rischi.\n"
            "3. Restituisci un piano operativo dettagliato passo-passo con percorsi file e comandi esatti, senza modificare nulla finche l'utente non approva (a meno che non chieda di procedere subito)."
        ),
    },
    {
        "command": "audit",
        "title": "Security & Network Auditor",
        "badge": "Sicurezza",
        "description": "Deep audit reale: eseguibili su porte TCP/UDP, connessioni attive, firewall, SMB/RDP, LAN, Tailscale e test endpoint.",
        "placeholder": "ambito da verificare (opzionale)...",
        "default_prompt": "Esegui un deep security audit completo di rete, processi esposti, firewall e servizi attivi segnalando ogni rischio reale.",
        "enable_web": False,
        "system_directive": (
            "[AGENTE ATTIVO: /audit - DEEP SECURITY & PENETRATION AUDITOR]\n"
            "Operativita chirurgica da Senior Security Engineer:\n"
            "1. Chiama `network_security_audit` UNA volta (include gia porte TCP/UDP con percorsi eseguibili reali, connessioni attive, firewall, SMB/RDP, vicini LAN ARP, peer Tailscale e probe live su eventuali Funnel).\n"
            "2. Approfondisci in modo mirato in 1-2 step extra SOLO i processi non di sistema su porte esposte 0.0.0.0/::: (es. `Get-CimInstance Win32_Process -Filter \"ProcessId=...\" | Select ProcessId,Name,CommandLine`), senza ripetere `netstat` o comandi gia eseguiti.\n"
            "3. Distingui nettamente 127.0.0.1 (solo locale), 0.0.0.0 (LAN) e Tailscale Funnel (internet pubblico). Nei rimedi indica comandi verificati (es. `tailscale funnel off` per disattivare il Funnel mantenendo la VPN) e scrivi subito il report completo."
        ),
    },
    {
        "command": "coder",
        "title": "Full-Stack Code Agent",
        "badge": "Codice",
        "description": "Esplora file, implementa modifiche pulite con edit_file/write_file ed esegue test e build.",
        "placeholder": "modifica o feature da implementare...",
        "default_prompt": "Analizza il codebase corrente e verifica lo stato dei componenti principali.",
        "enable_web": False,
        "system_directive": (
            "[AGENTE ATTIVO: /coder - SENIOR FULL-STACK ENGINEER AUTONOMO]\n"
            "Operativita stile Antigravity / Claude Code:\n"
            "1. Cerca sempre i simboli con `grep_search` e leggi il contesto reale con `read_file` prima di modificare.\n"
            "2. Applica modifiche pulite e modulari con `edit_file` o `write_file` su qualsiasi progetto del PC.\n"
            "3. Dopo ogni modifica, ESEGUI compilazione, lint, build o test reali tramite `run_command`: se qualcosa fallisce, leggi l'errore, correggi e riesegui finche tutto passa."
        ),
    },
    {
        "command": "team",
        "title": "Multi-Agent Swarm",
        "badge": "Sub-Agenti",
        "description": "Coordina sotto-agenti specializzati (Analyst, Coder, Verifier) tramite delegate_subagent.",
        "placeholder": "task complesso da dividere tra piu agenti...",
        "default_prompt": "Analizza lo stato completo di sistema, codice e sicurezza di OmniLocal usando sotto-agenti specializzati e produci un report unificato.",
        "enable_web": True,
        "system_directive": (
            "[AGENTE ATTIVO: /team - COORDINATORE MULTI-AGENTE SWARM]\n"
            "Operativita parallela stile Antigravity:\n"
            "1. Scomponi il task in 2 o 3 sotto-ruoli specializzati (es. 'Code Researcher', 'Security Auditor', 'SysAdmin', 'Verifier').\n"
            "2. Invoca `delegate_subagent(role=..., task=...)` in parallelo in un singolo turno dando a ciascun sub-agente obiettivi chiari e completi.\n"
            "3. Se i risultati mostrano dubbi o file da controllare, approfondisci con un altro turno di tool/verifiche prima della sintesi finale."
        ),
    },
    {
        "command": "sys",
        "title": "SysAdmin & Hardware",
        "badge": "Sistema",
        "description": "Diagnostica OS, dischi, CPU/GPU, processi attivi e dispositivi Android collegati via ADB.",
        "placeholder": "controllo hardware/processi (opzionale)...",
        "default_prompt": "Mostra lo stato completo del sistema: OS, shell, dischi, GPU/processi principali e dispositivi ADB collegati.",
        "enable_web": False,
        "system_directive": (
            "[AGENTE ATTIVO: /sys - SYSADMIN & HARDWARE ENGINEER CON PIENO POTERE]\n"
            "1. Chiama `get_system_info` e poi esegui comandi `run_command` mirati per leggere GPU/VRAM (`nvidia-smi`), RAM, processi piu pesanti, servizi, dischi e smartphone Android via `adb`.\n"
            "2. Se l'utente chiede modifiche di sistema o avvio/riavvio servizi, eseguile con `run_command` e verifica lo stato finale."
        ),
    },
    {
        "command": "fix",
        "title": "Bug Hunter & Auto-Fix",
        "badge": "Debug",
        "description": "Analizza log o stacktrace, trova la root cause nel codice, applica la patch e verifica.",
        "placeholder": "errore o comportamento da risolvere...",
        "default_prompt": "Controlla i log recenti del server e cerca eventuali errori o warning nei file di progetto.",
        "enable_web": False,
        "system_directive": (
            "[AGENTE ATTIVO: /fix - BUG HUNTER & AUTO-FIXER AUTONOMO]\n"
            "1. Ispeziona subito log, traceback e processi attivi con `run_command`/`read_file` e cerca la causa radice con `grep_search`.\n"
            "2. Applica la patch minima con `edit_file` (o usa `delegate_subagent` se il bug coinvolge piu file).\n"
            "3. Verifica obbligatoriamente il fix con test/compilazione tramite `run_command` prima di chiudere."
        ),
    },
    {
        "command": "research",
        "title": "Deep Web Researcher",
        "badge": "Web Search",
        "description": "Esegue ricerche web mirate con web_search e sintetizza fonti aggiornate con URL reali.",
        "placeholder": "argomento o documentazione da cercare...",
        "default_prompt": "Dimmi quale argomento o documentazione aggiornata vuoi approfondire online.",
        "enable_web": True,
        "system_directive": (
            "[AGENTE ATTIVO: /research - DEEP WEB & DOCS RESEARCHER]\n"
            "1. Esegui piu query `web_search` mirate (o incrociale con `read_file`/`grep_search` se riguarda librerie nel progetto).\n"
            "2. Estrai i fatti concreti confrontando piu fonti e cita sempre gli URL esatti."
        ),
    },
    {
        "command": "terminal",
        "title": "Direct Shell Executor",
        "badge": "Shell",
        "description": "Esegue comandi reali su PowerShell / Bash dell'host e interpreta l'output.",
        "placeholder": "comando o operazione da eseguire...",
        "default_prompt": "Verifica la directory corrente e i processi principali attivi.",
        "enable_web": False,
        "system_directive": (
            "[AGENTE ATTIVO: /terminal - DIRECT SHELL & OPS EXECUTOR]\n"
            "1. Traduci la richiesta in comandi precisi su `run_command` (PowerShell su Windows, bash/sh su Linux/macOS).\n"
            "2. Se un comando restituisce errore, diagnosticalo ed esegui il comando corretto finche l'operazione non riesce."
        ),
    },
    {
        "command": "loop",
        "title": "Supervised Agent Loop (Cord.md)",
        "badge": "Worker+Sup",
        "description": "Esegue task in locale (Qwen4 Strata) supervisionati da OpenRouter API oppure da Antigravity/Codex via Cord.md Inbox.",
        "placeholder": "[--openrouter | --inbox] obiettivo da completare in autonomia...",
        "default_prompt": "Verifica lo stato di backend e frontend del progetto e segnala eventuali problemi.",
        "enable_web": False,
        "system_directive": (
            "[AGENTE ATTIVO: /loop - SUPERVISED AGENT LOOP (Cord.md)]\n"
            "Esegue worker locale + supervisore selettivo tramite supervisor_loop.py."
        ),
    },
    {
        "command": "salute",
        "title": "Assistente Salute (100% Locale)",
        "badge": "Salute",
        "persona": "salute",
        "description": "Analisi referti medici, esami e salute personale in modalità 100% locale e isolata.",
        "placeholder": "domanda sui tuoi esami o allega un referto...",
        "default_prompt": "Dimmi quale referto o domanda sulla salute vuoi analizzare insieme.",
        "enable_web": False,
        "system_directive": "",
    },
    {
        "command": "coach",
        "title": "Personal Trainer & Fitness",
        "badge": "Coach",
        "persona": "coach",
        "description": "Schede allenamento, progressioni, recupero e obiettivi fisici.",
        "placeholder": "obiettivo, allenamento o stato fisico...",
        "default_prompt": "Dimmi quale obiettivo o allenamento vuoi pianificare oggi.",
        "enable_web": True,
        "system_directive": "",
    },
    {
        "command": "casa",
        "title": "Controllo Casa & Domotica",
        "badge": "Casa",
        "persona": "casa",
        "description": "Gestione dispositivi smart home, luci, clima e routine.",
        "placeholder": "comando o controllo per la casa...",
        "default_prompt": "Dimmi quale stanza o dispositivo vuoi controllare.",
        "enable_web": False,
        "system_directive": "",
    },
    {
        "command": "mail",
        "title": "Segretario Email & Agenda",
        "badge": "Mail",
        "persona": "mail",
        "description": "Email, scadenze e bozze (sempre locale, conferma prima di inviare).",
        "placeholder": "cerca email, riassumi messaggi o prepara bozza...",
        "default_prompt": "Dimmi quali comunicazioni o appuntamenti vuoi organizzare.",
        "enable_web": False,
        "system_directive": "",
    },
    {
        "command": "goal",
        "title": "Obiettivo Persistente (/goal)",
        "badge": "Goal",
        "description": "Imposta, mostra o aggiorna l'obiettivo persistente di questa chat (resta visibile anche dopo /compact).",
        "placeholder": "es. Migliorare la velocità del backend e portare i test al 100%...",
        "default_prompt": "Mostra lo stato dell'obiettivo corrente della sessione con `get_goal`.",
        "enable_web": False,
        "system_directive": (
            "[COMANDO /goal ATTIVO]\n"
            "Usa `set_goal`, `get_goal` o `update_goal` per gestire l'obiettivo persistente di questa conversazione "
            "e conferma all'utente l'obiettivo attivo con criteri di completamento chiari."
        ),
    },
    {
        "command": "compact",
        "title": "Compattazione Contesto (/compact)",
        "badge": "Contesto",
        "description": "Compatta subito la cronologia in un checkpoint strutturato a 3 livelli liberando token.",
        "placeholder": "opzionale: istruzione su cosa tenere a mente dopo il compact...",
        "default_prompt": "Compatta il contesto della conversazione corrente.",
        "enable_web": False,
        "system_directive": "",
    },
    {
        "command": "cad",
        "title": "CAD 3D & Schede PCB (Pro)",
        "badge": "CAD Pro",
        "description": "Progetta modelli 3D parametrici (.STEP/.STL con Build123d) e schede elettroniche KiCad + SPICE.",
        "placeholder": "es. Progetta un case 80x50x25 mm con 4 fori M3 e scasso USB-C...",
        "default_prompt": "Elenca i progetti CAD/PCB esistenti con `cad_list_projects` o chiedi quale modello 3D / scheda progettare.",
        "enable_web": False,
        "system_directive": (
            "[ACTIVE AGENT: /cad - 3D CAD, FUSION 360, DATASHEET & 3D PRINT ENGINEER (PRO)]\n"
            "1. COMMERCIAL COMPONENTS RULE: Before modeling an enclosure, mount, or adapter for ANY commercial board/part "
            "(Arduino, ESP32, Raspberry Pi, NEMA motor, servo, sensor, battery, connector), ALWAYS call `cad_fetch_datasheet` "
            "first to verify exact mechanical dimensions, mounting hole coordinates, and connector cutouts—never guess hole coordinates from memory.\n"
            "2. 3D MODELING: Use `cad_build_3d` with clean parametric `build123d` code (mm variables, walls, fillets, clearances, `result = ...`), "
            "or `mcp__fusion360__fusion_run_script` for direct native Fusion 360 modeling. Always verify solid validity, dimensions, and mass (`cad_check_step`).\n"
            "3. FUSION 360 SYNC: If the user mentions Fusion 360 after `cad_build_3d`, ALWAYS push the `.STEP` into Fusion using "
            "`mcp__fusion360__fusion_import_step(path_or_slug=<slug>)`, then optionally call `mcp__fusion360__fusion_capture_viewport` to verify visually.\n"
            "4. NO MATPLOTLIB SHELL PREVIEWS: Never run `run_command` with `matplotlib` to draw previews—use CAD & PCB 3D Viewer or `fusion_capture_viewport`.\n"
            "5. 3D PRINTING & ELECTRONICS: Use `cad_slice_or_print` to open in the user's slicer or send to their 3D printer; use `pcb_generate_kicad` and `spice_run_sim` for electronics."
        ),
    },
]


def get_slash_commands() -> List[Dict[str, Any]]:
    return [
        {
            "command": c["command"],
            "title": c["title"],
            "badge": c["badge"],
            "description": c["description"],
            "placeholder": c["placeholder"],
        }
        for c in SLASH_COMMANDS
    ]


def resolve_slash_command(raw_message: str) -> Tuple[Optional[Dict[str, Any]], str]:
    """Se il messaggio inizia con /comando, restituisce i metadati dell'agente e il prompt espanso."""
    text = (raw_message or "").strip()
    if not text.startswith("/"):
        return None, raw_message
    match = re.match(r"^/([a-zA-Z0-9_-]+)(?:\s+(.*))?$", text, re.DOTALL)
    if not match:
        return None, raw_message
    cmd_name = match.group(1).lower()
    remainder = (match.group(2) or "").strip()
    for meta in SLASH_COMMANDS:
        if meta["command"] == cmd_name:
            effective = remainder if remainder else meta["default_prompt"]
            return meta, effective
    return None, raw_message
