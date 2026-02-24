PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS countries (
    name TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS general_holidays (
    name TEXT PRIMARY KEY,
    date TEXT
);

CREATE TABLE IF NOT EXISTS orthodox_holidays (
    name TEXT PRIMARY KEY,
    date TEXT
);

CREATE TABLE IF NOT EXISTS national_holidays (
    name TEXT PRIMARY KEY,
    date TEXT,
    holiday_original_name TEXT
);

CREATE TABLE IF NOT EXISTS national_holidays_countries (
    holiday_name TEXT, 
    country_name TEXT,
    FOREIGN KEY (holiday_name) REFERENCES national_holidays(name),
    FOREIGN KEY (country_name) REFERENCES countries(name)
);

CREATE TABLE IF NOT EXISTS name_days (
    name TEXT,
    date TEXT
);

CREATE TABLE IF NOT EXISTS events (
    name TEXT,
    date TEXT
);

CREATE INDEX IF NOT EXISTS idx_general_holidays_date ON general_holidays(date);
CREATE INDEX IF NOT EXISTS idx_orthodox_holidays_date ON orthodox_holidays(date);
CREATE INDEX IF NOT EXISTS idx_national_holidays_date ON national_holidays(date);
CREATE INDEX IF NOT EXISTS idx_name_days_date ON name_days(date);
CREATE INDEX IF NOT EXISTS idx_name_days_name ON name_days(name);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
