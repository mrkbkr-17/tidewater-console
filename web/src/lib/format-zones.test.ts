import { afterEach, describe, expect, it } from "vitest";
import { hourMarks } from "@/components/blocks/timeline";
import { clock, localStamp, stampTitle, toMs, when, zoneName } from "@/lib/format";
import { parseCell } from "@/lib/table-sort";

// Times across daylight saving changes and odd browser zones. The browser's
// zone is set with TZ here, the same way a browser runs in it; web/e2e/tests/time-zones.spec.ts reads the pages in
// real zones too.

const saved = process.env.TZ;
afterEach(() => {
  if (saved === undefined) delete process.env.TZ;
  else process.env.TZ = saved;
});
const inZone = (tz: string, fn: () => void) => {
  process.env.TZ = tz;
  fn();
};

describe("the clocks changing", () => {
  it("reads the hour that is skipped and the hour that repeats in New York", () => {
    inZone("America/New_York", () => {
      const before = Date.parse("2026-03-08T06:59:00Z"), after = Date.parse("2026-03-08T07:00:00Z");
      const now = Date.parse("2026-03-08T12:00:00Z");
      expect([when(before, now), when(after, now)]).toEqual(["Mar 8 01:59", "Mar 8 03:00"]);
      expect([zoneName(before), zoneName(after)]).toEqual(["EST", "EDT"]);
      expect(stampTitle(after)).toBe("Mar 8 2026 03:00 EDT (your time) · Mar 8 2026 07:00 UTC");

      // 01:30 happens twice in the autumn; both read 01:30, with their own zone and UTC.
      const first = Date.parse("2026-11-01T05:30:00Z"), second = Date.parse("2026-11-01T06:30:00Z");
      const fallNow = Date.parse("2026-11-01T12:00:00Z");
      expect([when(first, fallNow), when(second, fallNow)]).toEqual(["Nov 1 01:30", "Nov 1 01:30"]);
      expect([zoneName(first), zoneName(second)]).toEqual(["EDT", "EST"]);
      expect(stampTitle(first)).toContain("Nov 1 2026 01:30 EDT (your time) · Nov 1 2026 05:30 UTC");
      expect(stampTitle(second)).toContain("Nov 1 2026 01:30 EST (your time) · Nov 1 2026 06:30 UTC");
      expect([localStamp(first), localStamp(second)]).toEqual(["Nov 1 2026 01:30 EDT", "Nov 1 2026 01:30 EST"]);
    });
  });

  it("keeps half-hour clock changes on the whole hour (Lord Howe)", () => {
    inZone("Australia/Lord_Howe", () => {
      const start = Date.parse("2026-10-03T12:00:00Z"), end = Date.parse("2026-10-04T12:00:00Z");
      expect([when(start, start), when(end, end)]).toEqual(["Oct 3 22:30", "Oct 4 23:00"]);
      // The clocks go forward by half an hour at 02:00 on Oct 4: marks must stay on whole local hours after it.
      expect(hourMarks(start, end).map((t) => clock(t))).toEqual(["00:00", "06:00", "12:00", "18:00"]);
      expect(hourMarks(start, end).every((t) => new Date(t).getMinutes() === 0 && new Date(t).getSeconds() === 0)).toBe(true);
      expect([zoneName(Date.parse("2026-10-03T15:00:00Z")), zoneName(Date.parse("2026-10-03T15:30:00Z"))]).toEqual(["GMT+10:30", "GMT+11"]);
      // And back again by half an hour on April 5, from 02:00 to 01:30 standard time.
      const fallStart = Date.parse("2026-04-04T12:00:00Z"), fallEnd = Date.parse("2026-04-05T12:00:00Z");
      expect(hourMarks(fallStart, fallEnd).map((t) => clock(t))).toEqual(["00:00", "06:00", "12:00", "18:00"]);
      expect([zoneName(Date.parse("2026-04-04T14:59:00Z")), zoneName(Date.parse("2026-04-04T15:01:00Z"))]).toEqual(["GMT+11", "GMT+10:30"]);
    });
  });

  it("keeps the hour marks whole in zones three quarters of an hour off UTC", () => {
    for (const tz of ["Asia/Kathmandu", "Pacific/Chatham", "America/St_Johns"]) {
      inZone(tz, () => {
        const start = Date.parse("2026-12-18T12:00:00Z"), end = start + 24 * 3600e3;
        const marks = hourMarks(start, end);
        expect(marks.length, tz).toBeGreaterThan(2);
        for (const t of marks) {
          expect(new Date(t).getMinutes(), tz).toBe(0);
          expect(new Date(t).getHours() % 6, tz).toBe(0);
        }
      });
    }
  });
});

describe("odd zones", () => {
  it("names the zone as the browser writes it, and reads the same moment as UTC", () => {
    const t = Date.parse("2026-12-17T09:05:00Z");
    const now = Date.parse("2026-12-17T12:00:00Z");
    inZone("Asia/Kathmandu", () => {
      expect([when(t, now), zoneName(t)]).toEqual(["Dec 17 14:50", "GMT+5:45"]);
      expect(stampTitle(t)).toBe("Dec 17 2026 14:50 GMT+5:45 (your time) · Dec 17 2026 09:05 UTC");
    });
    inZone("Pacific/Chatham", () => {
      expect([when(t, now), zoneName(t)]).toEqual(["Dec 17 22:50", "GMT+13:45"]);
      const winter = Date.parse("2026-07-15T09:05:00Z");
      expect([when(winter, winter), zoneName(winter)]).toEqual(["Jul 15 21:50", "GMT+12:45"]);
    });
    inZone("America/St_Johns", () => {
      expect([when(t, now), zoneName(t)]).toEqual(["Dec 17 05:35", "GMT-3:30"]);
      const summer = Date.parse("2026-07-15T09:05:00Z");
      expect([when(summer, summer), zoneName(summer)]).toEqual(["Jul 15 06:35", "GMT-2:30"]);
    });
    inZone("Pacific/Kiritimati", () => {
      expect(when(t, now)).toBe("Dec 17 23:05");
      expect(zoneName(t)).toBe("GMT+14");
    });
  });

  it("reads a time with no zone as UTC in every zone, and an offset as the moment it names", () => {
    inZone("America/New_York", () => {
      expect(toMs("2026-03-08T02:30:00")).toBe(Date.UTC(2026, 2, 8, 2, 30));
      expect(toMs("2026-03-08T02:30:00-05:00")).toBe(Date.UTC(2026, 2, 8, 7, 30));
      expect(toMs("2026-07-15T09:05:00+05:45")).toBe(Date.UTC(2026, 6, 15, 3, 20));
      expect(toMs("2026-11-01T01:30:00-04:00")).not.toBe(toMs("2026-11-01T01:30:00-05:00"));
    });
  });
});

describe("console wording sorted by its own clock", () => {
  it("reads a time without UTC as the person's own clock, with it as UTC", () => {
    inZone("America/New_York", () => {
      const local = parseCell("Dec 17 2026 09:05"), utc = parseCell("Dec 17 2026 09:05 UTC");
      expect(local).toMatchObject({ kind: "date", ms: new Date(2026, 11, 17, 9, 5).getTime() });
      expect(utc).toMatchObject({ kind: "date", ms: Date.UTC(2026, 11, 17, 9, 5) });
      // On the day the clocks go forward, 03:00 EDT is 07:00 UTC and 01:30 EST is 06:30 UTC.
      expect(Date.parse("2026-03-08T07:00:00Z")).toBeGreaterThan(Date.parse("2026-03-08T06:30:00Z"));
      expect(parseCell("Mar 8 2026 03:00")).toMatchObject({ ms: Date.parse("2026-03-08T07:00:00Z") });
      expect(parseCell("Mar 8 2026 01:30")).toMatchObject({ ms: Date.parse("2026-03-08T06:30:00Z") });
    });
  });
});
