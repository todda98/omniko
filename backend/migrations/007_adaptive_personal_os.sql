-- 007_adaptive_personal_os: Adaptive Personal OS Core tables
-- Covers: Adaptive Profiles, Signal History, Calendar & Occasions, Smart Wardrobe,
-- Indirect Signals, Daily Journal, Morning Briefings, and Weather Cache.
-- Idempotent: every object uses IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS user_adaptive_profiles (
    owner_id TEXT PRIMARY KEY,
    archetype TEXT NOT NULL DEFAULT 'balanced',
    local_only INTEGER NOT NULL DEFAULT 0,
    roles_json TEXT NOT NULL DEFAULT '[]',
    goals_json TEXT NOT NULL DEFAULT '[]',
    preferences_json TEXT NOT NULL DEFAULT '{}',
    signal_weights_json TEXT NOT NULL DEFAULT '{}',
    ui_overrides_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_signal_history (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    date TEXT NOT NULL,
    signal_type TEXT NOT NULL,
    delta REAL NOT NULL,
    new_weight REAL NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_sig_hist_owner_date
    ON profile_signal_history(owner_id, date);

CREATE TABLE IF NOT EXISTS calendar_events (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'default',
    uid TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL DEFAULT '',
    all_day INTEGER NOT NULL DEFAULT 0,
    category TEXT NOT NULL DEFAULT 'general',
    recurrence TEXT NOT NULL DEFAULT '',
    reminder_minutes INTEGER NOT NULL DEFAULT 30,
    source TEXT NOT NULL DEFAULT 'local',
    dress_code TEXT NOT NULL DEFAULT '',
    energy_cost INTEGER NOT NULL DEFAULT 2,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cal_owner_uid
    ON calendar_events(owner_id, uid) WHERE uid != '';
CREATE INDEX IF NOT EXISTS idx_cal_owner_start
    ON calendar_events(owner_id, start_at);

CREATE TABLE IF NOT EXISTS occasions_people (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'default',
    person_name TEXT NOT NULL,
    relationship TEXT NOT NULL DEFAULT '',
    occasion_type TEXT NOT NULL DEFAULT 'birthday',
    month_day TEXT NOT NULL,
    year INTEGER,
    lead_days INTEGER NOT NULL DEFAULT 14,
    interests_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    budget_hint TEXT NOT NULL DEFAULT '',
    gift_ideas_json TEXT NOT NULL DEFAULT '[]',
    last_prompted_year INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_occ_owner_md
    ON occasions_people(owner_id, month_day);

CREATE TABLE IF NOT EXISTS wardrobe_items (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'default',
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'top',
    colors_json TEXT NOT NULL DEFAULT '[]',
    seasons_json TEXT NOT NULL DEFAULT '["all"]',
    styles_json TEXT NOT NULL DEFAULT '["casual"]',
    warmth INTEGER NOT NULL DEFAULT 2,
    waterproof INTEGER NOT NULL DEFAULT 0,
    clean_status TEXT NOT NULL DEFAULT 'clean',
    wear_count INTEGER NOT NULL DEFAULT 0,
    last_worn_at TEXT NOT NULL DEFAULT '',
    image_data_url TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wardrobe_owner_cat
    ON wardrobe_items(owner_id, category, clean_status);

CREATE TABLE IF NOT EXISTS wardrobe_outfits (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'default',
    date TEXT NOT NULL,
    occasion_label TEXT NOT NULL DEFAULT '',
    item_ids_json TEXT NOT NULL DEFAULT '[]',
    weather_summary TEXT NOT NULL DEFAULT '',
    score REAL NOT NULL DEFAULT 0.0,
    reason TEXT NOT NULL DEFAULT '',
    accepted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outfits_owner_date
    ON wardrobe_outfits(owner_id, date);

CREATE TABLE IF NOT EXISTS indirect_signal_snapshots (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'default',
    date TEXT NOT NULL,
    sleep_min REAL,
    sleep_efficiency REAL,
    steps INTEGER,
    active_kcal REAL,
    workout_min REAL,
    resting_hr REAL,
    hrv_ms REAL,
    calendar_events_count INTEGER NOT NULL DEFAULT 0,
    calendar_busy_min INTEGER NOT NULL DEFAULT 0,
    app_turns_count INTEGER NOT NULL DEFAULT 0,
    craft_minutes REAL NOT NULL DEFAULT 0,
    rhythm_index REAL NOT NULL DEFAULT 0,
    readiness_index REAL NOT NULL DEFAULT 0,
    load_index REAL NOT NULL DEFAULT 0,
    signals_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_signals_owner_date
    ON indirect_signal_snapshots(owner_id, date);

CREATE TABLE IF NOT EXISTS daily_journal_entries (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'default',
    date TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    summary_md TEXT NOT NULL DEFAULT '',
    user_notes TEXT NOT NULL DEFAULT '',
    mood_score INTEGER,
    energy_score INTEGER,
    tags_json TEXT NOT NULL DEFAULT '[]',
    signals_snapshot_id TEXT NOT NULL DEFAULT '',
    generation_mode TEXT NOT NULL DEFAULT 'deterministic',
    user_edited INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_owner_date
    ON daily_journal_entries(owner_id, date);

CREATE TABLE IF NOT EXISTS morning_briefings (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'default',
    date TEXT NOT NULL,
    profile_archetype TEXT NOT NULL DEFAULT 'balanced',
    tone TEXT NOT NULL DEFAULT 'neutral',
    text_md TEXT NOT NULL,
    spoken_script TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    tts_voice TEXT NOT NULL DEFAULT '',
    audio_b64_cached INTEGER NOT NULL DEFAULT 0,
    delivered_via_json TEXT NOT NULL DEFAULT '[]',
    acknowledged_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_briefing_owner_date
    ON morning_briefings(owner_id, date);

CREATE TABLE IF NOT EXISTS weather_cache (
    cache_key TEXT PRIMARY KEY,
    city TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT 'en',
    payload_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);
