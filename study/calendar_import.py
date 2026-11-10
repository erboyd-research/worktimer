"""Read a bounded local ICS calendar export into Study Ledger events."""

from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta, timezone


MAX_FILE_BYTES = 2_000_000
WEEKDAYS = {"MO": 0, "TU": 1, "WE": 2, "TH": 3, "FR": 4, "SA": 5, "SU": 6}


def london_offset(naive: datetime) -> timezone:
    year = naive.year
    march = date(year, 3, 31)
    october = date(year, 10, 31)
    summer_start = march - timedelta(days=(march.weekday() + 1) % 7)
    summer_end = october - timedelta(days=(october.weekday() + 1) % 7)
    # Google exports use local wall times. Timetable events are outside the
    # ambiguous 01:00 clock-change hour; use the pre-transition offset there.
    in_summer = (naive.date() > summer_start or
                 (naive.date() == summer_start and naive.hour >= 2)) and (
                 naive.date() < summer_end or
                 (naive.date() == summer_end and naive.hour < 2))
    return timezone(timedelta(hours=1 if in_summer else 0))


def unfold(content: str) -> list[str]:
    lines = []
    for line in content.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if line.startswith((" ", "\t")) and lines:
            lines[-1] += line[1:]
        else:
            lines.append(line)
    return lines


def unescape(value: str) -> str:
    return re.sub(r"\\([nN,;\\])", lambda m: "\n" if m[1].lower() == "n" else m[1], value)


def property_parts(line: str) -> tuple[str, dict, str]:
    if ":" not in line:
        return "", {}, ""
    name_and_params, value = line.split(":", 1)
    parts = name_and_params.split(";")
    params = {}
    for part in parts[1:]:
        if "=" in part:
            key, item = part.split("=", 1)
            params[key.upper()] = item.strip('"')
    return parts[0].upper(), params, value


def raw_events(content: str) -> list[dict]:
    if "BEGIN:VCALENDAR" not in content or "END:VCALENDAR" not in content:
        raise ValueError("This is not an .ics calendar file.")
    events = []
    current = None
    for line in unfold(content):
        if line == "BEGIN:VEVENT":
            current = {}
        elif line == "END:VEVENT" and current is not None:
            events.append(current)
            current = None
        elif current is not None:
            name, params, value = property_parts(line)
            if name:
                current.setdefault(name, []).append((params, value))
    if not events:
        raise ValueError("No calendar events were found in this .ics file.")
    return events


def field(event: dict, name: str):
    return event.get(name, [({}, "")])[0]


def parse_time(params: dict, value: str) -> datetime:
    zone = params.get("TZID", "").strip('"')
    if zone and zone not in {"Europe/London", "GMT", "Etc/UTC", "UTC"}:
        raise ValueError(f"Unsupported calendar timezone: {zone}. Export the calendar in Europe/London or UTC.")
    if params.get("VALUE") == "DATE" or re.fullmatch(r"\d{8}", value):
        naive = datetime.combine(datetime.strptime(value, "%Y%m%d").date(), time.min)
    else:
        try:
            naive = datetime.strptime(value.rstrip("Z"), "%Y%m%dT%H%M%S")
        except ValueError as exc:
            raise ValueError("A calendar event has an unsupported date/time.") from exc
    if value.endswith("Z") or zone in {"GMT", "Etc/UTC", "UTC"}:
        return naive.replace(tzinfo=timezone.utc)
    return naive.replace(tzinfo=london_offset(naive))


def localize(naive: datetime, is_utc: bool) -> datetime:
    if is_utc:
        return naive.replace(tzinfo=timezone.utc)
    return naive.replace(tzinfo=london_offset(naive))


def recurrence_dates(start: datetime, rule: str, window_start: date, window_end: date, is_utc: bool):
    parts = dict(piece.split("=", 1) for piece in rule.split(";") if "=" in piece)
    frequency = parts.get("FREQ")
    if frequency not in {"DAILY", "WEEKLY", "MONTHLY", "YEARLY"}:
        raise ValueError(f"Unsupported repeating event: {frequency or 'unknown'}.")
    if "BYSETPOS" in parts:
        raise ValueError("Calendar repeats using BYSETPOS are not supported.")
    interval = int(parts.get("INTERVAL", "1"))
    if not 1 <= interval <= 366:
        raise ValueError("Unsupported repeat interval in calendar file.")
    count = int(parts.get("COUNT", "10000"))
    until = parse_time({}, parts["UNTIL"]) if "UNTIL" in parts else None
    byday = parts.get("BYDAY", "").split(",") if parts.get("BYDAY") else []
    weekday_rules = []
    for token in byday:
        match = re.fullmatch(r"([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)", token)
        if not match:
            raise ValueError("Unsupported repeat weekdays in calendar file.")
        weekday_rules.append((int(match[1]) if match[1] else None, WEEKDAYS[match[2]]))
    if frequency == "WEEKLY" and any(n is not None for n, _ in weekday_rules):
        raise ValueError("Unsupported repeat weekdays in calendar file.")
    months = {int(x) for x in parts.get("BYMONTH", "").split(",") if x}
    monthdays = {int(x) for x in parts.get("BYMONTHDAY", "").split(",") if x}
    if any(x < 1 or x > 12 for x in months) or any(x == 0 or x < -31 or x > 31 for x in monthdays):
        raise ValueError("Unsupported repeat month or day in calendar file.")
    generated = 0
    limit = min(window_end, start.date() + timedelta(days=366 * 15))
    for day_number in range((limit - start.date()).days + 1):
        candidate = start.date() + timedelta(days=day_number)
        if frequency == "DAILY" and day_number % interval:
            continue
        if frequency == "WEEKLY":
            if (day_number // 7) % interval or candidate.weekday() not in ({d for _, d in weekday_rules} or {start.weekday()}):
                continue
        if frequency in {"MONTHLY", "YEARLY"}:
            month_delta = (candidate.year - start.year) * 12 + candidate.month - start.month
            if frequency == "MONTHLY" and month_delta % interval:
                continue
            if frequency == "YEARLY" and (candidate.year - start.year) % interval:
                continue
            if frequency == "YEARLY" and candidate.month not in (months or {start.month}):
                continue
            if months and candidate.month not in months:
                continue
            next_month = date(candidate.year + (candidate.month == 12), candidate.month % 12 + 1, 1)
            last_day = (next_month - timedelta(days=1)).day
            if monthdays and candidate.day not in {x if x > 0 else last_day + x + 1 for x in monthdays}:
                continue
            if weekday_rules:
                matching = False
                for ordinal, weekday in weekday_rules:
                    if candidate.weekday() != weekday:
                        continue
                    if ordinal is None:
                        matching = True
                    elif ordinal > 0 and (candidate.day - 1) // 7 + 1 == ordinal:
                        matching = True
                    elif ordinal < 0 and -((last_day - candidate.day) // 7 + 1) == ordinal:
                        matching = True
                if not matching:
                    continue
            elif not monthdays and candidate.day != start.day:
                continue
        occurrence = localize(datetime.combine(candidate, start.timetz().replace(tzinfo=None)), is_utc)
        if until and ((len(parts["UNTIL"]) == 8 and candidate > until.date()) or
                      (len(parts["UNTIL"]) != 8 and occurrence.astimezone(timezone.utc) > until.astimezone(timezone.utc))):
            break
        generated += 1
        if generated > count:
            break
        if candidate >= window_start:
            yield occurrence


def parse_ics(content: str, today: date | None = None) -> list[dict]:
    """Import explicit events and common Google daily/weekly recurrence patterns.

    Expands repeating events from the past 30 days through the next 120 days.
    Explicit dated events are kept regardless of their date.
    """
    today = today or date.today()
    window_start, window_end = today - timedelta(days=30), today + timedelta(days=120)
    events = raw_events(content)
    overrides = {}
    for event in events:
        if "RECURRENCE-ID" in event:
            uid = field(event, "UID")[1]
            params, value = field(event, "RECURRENCE-ID")
            overrides[(uid, parse_time(params, value).astimezone(timezone.utc))] = event
    output = []
    for event in events:
        if "RECURRENCE-ID" in event:
            continue
        uid = field(event, "UID")[1]
        title = unescape(field(event, "SUMMARY")[1]).strip()
        if not uid or not title or "DTSTART" not in event:
            continue
        start_params, start_value = field(event, "DTSTART")
        start = parse_time(start_params, start_value)
        is_utc = start_value.endswith("Z") or start_params.get("TZID", "") in {"GMT", "Etc/UTC", "UTC"}
        if "DTEND" in event:
            end = parse_time(*field(event, "DTEND"))
        elif "DURATION" in event:
            duration = field(event, "DURATION")[1]
            match = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?", duration)
            if not match:
                raise ValueError("Unsupported calendar event duration.")
            end = start + timedelta(days=int(match[1] or 0), hours=int(match[2] or 0), minutes=int(match[3] or 0))
        else:
            end = start + (timedelta(days=1) if len(field(event, "DTSTART")[1]) == 8 else timedelta(hours=1))
        duration = end.astimezone(timezone.utc) - start.astimezone(timezone.utc)
        if duration <= timedelta(0):
            continue
        excluded = set()
        for params, values in event.get("EXDATE", []):
            excluded.update(parse_time(params, item).astimezone(timezone.utc) for item in values.split(","))
        rule = field(event, "RRULE")[1]
        starts = recurrence_dates(start, rule, window_start, window_end, is_utc) if rule else [start]
        for occurrence in starts:
            key = (uid, occurrence.astimezone(timezone.utc))
            exception = overrides.pop(key, None)
            if key[1] in excluded and exception is None:
                continue
            source = exception or event
            if field(source, "STATUS")[1] == "CANCELLED":
                continue
            actual_start = parse_time(*field(source, "DTSTART")) if exception else occurrence
            actual_end = parse_time(*field(source, "DTEND")) if exception and "DTEND" in source else actual_start.astimezone(timezone.utc) + duration
            output.append({
                "id": "ics:" + uid + ("@" + occurrence.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ") if rule else ""),
                "summary": unescape(field(source, "SUMMARY")[1] or title),
                "start": actual_start.isoformat(),
                "end": actual_end.isoformat(),
                "location": unescape(field(source, "LOCATION")[1]),
                "url": unescape(field(source, "URL")[1]),
            })
    if not output:
        raise ValueError("No usable events were found. Check the calendar file and its date range.")
    return output
