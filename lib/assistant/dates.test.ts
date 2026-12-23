import { describe, expect, it } from "vitest";
import { resolveDue } from "./dates";

// Tuesday, 22 December 2026.
const TUESDAY = new Date("2026-12-22T10:00:00Z");

describe("resolveDue: no change / clear", () => {
  it("leaves the date unchanged when due is omitted", () => {
    expect(resolveDue(undefined, TUESDAY, "UTC")).toEqual({});
  });

  it("clears the date when due is null", () => {
    expect(resolveDue(null, TUESDAY, "UTC")).toEqual({ value: null });
  });
});

describe("resolveDue: exact date", () => {
  it("accepts a real date", () => {
    expect(resolveDue({ date: "2027-01-12" }, TUESDAY, "UTC")).toEqual({
      value: "2027-01-12",
    });
  });

  it("accepts a date together with kind", () => {
    expect(resolveDue({ kind: "date", date: "2026-12-30" }, TUESDAY, "UTC")).toEqual({
      value: "2026-12-30",
    });
  });

  it.each(["2026-02-30", "12.01.2027", "2027-13-01", "tomorrow"])(
    "rejects %s",
    (date) => {
      expect(resolveDue({ date }, TUESDAY, "UTC").error).toBeDefined();
    },
  );
});

describe("resolveDue: days from today", () => {
  it.each([
    [0, "2026-12-22"],
    [1, "2026-12-23"],
    [10, "2027-01-01"], // crosses the year boundary
  ])("%i days from Tuesday 22 Dec", (days, expected) => {
    expect(resolveDue({ days }, TUESDAY, "UTC")).toEqual({ value: expected });
  });

  it.each([-1, 1.5, 366])("rejects %s", (days) => {
    expect(resolveDue({ days }, TUESDAY, "UTC").error).toBeDefined();
  });

  it("handles a leap day", () => {
    const now = new Date("2028-02-27T10:00:00Z");
    expect(resolveDue({ days: 2 }, now, "UTC")).toEqual({ value: "2028-02-29" });
    expect(resolveDue({ days: 3 }, now, "UTC")).toEqual({ value: "2028-03-01" });
  });
});

describe("resolveDue: weekday", () => {
  it("picks the nearest Friday after today", () => {
    expect(resolveDue({ weekday: "friday" }, TUESDAY, "UTC")).toEqual({
      value: "2026-12-25",
    });
  });

  it("picks Friday of next week for 'next friday'", () => {
    expect(resolveDue({ weekday: "friday", week: "next" }, TUESDAY, "UTC")).toEqual({
      value: "2027-01-01",
    });
  });

  it("understands 'next friday' written in the weekday field", () => {
    expect(resolveDue({ weekday: "next friday" }, TUESDAY, "UTC")).toEqual({
      value: "2027-01-01",
    });
  });

  it("ignores case and spaces", () => {
    expect(resolveDue({ weekday: "  Friday " }, TUESDAY, "UTC")).toEqual({
      value: "2026-12-25",
    });
    expect(resolveDue({ weekday: "friday", week: "NEXT" }, TUESDAY, "UTC")).toEqual({
      value: "2027-01-01",
    });
  });

  it("means a week later when the weekday is today", () => {
    expect(resolveDue({ weekday: "tuesday" }, TUESDAY, "UTC")).toEqual({
      value: "2026-12-29",
    });
  });

  it("handles days earlier in the week and Sunday", () => {
    expect(resolveDue({ weekday: "monday" }, TUESDAY, "UTC")).toEqual({
      value: "2026-12-28",
    });
    expect(resolveDue({ weekday: "sunday" }, TUESDAY, "UTC")).toEqual({
      value: "2026-12-27",
    });
    expect(resolveDue({ weekday: "sunday", week: "next" }, TUESDAY, "UTC")).toEqual({
      value: "2027-01-03",
    });
  });

  it("rejects an unknown weekday and an empty object", () => {
    expect(resolveDue({ weekday: "funday" }, TUESDAY, "UTC").error).toBeDefined();
    expect(resolveDue({}, TUESDAY, "UTC").error).toBeDefined();
  });
});

describe("resolveDue: time zones", () => {
  // 23:30 UTC on the 22nd is already 01:30 on the 23rd in Kyiv.
  const lateEvening = new Date("2026-12-22T23:30:00Z");

  it("uses the calendar date of the user's time zone", () => {
    expect(resolveDue({ days: 0 }, lateEvening, "UTC")).toEqual({ value: "2026-12-22" });
    expect(resolveDue({ days: 0 }, lateEvening, "Europe/Kiev")).toEqual({
      value: "2026-12-23",
    });
  });

  it("is not shifted by the daylight saving change", () => {
    // Saturday 27 March 2027, the night before clocks go forward in Kyiv.
    const now = new Date("2027-03-27T12:00:00Z");
    expect(resolveDue({ days: 2 }, now, "Europe/Kiev")).toEqual({ value: "2027-03-29" });
    expect(resolveDue({ weekday: "monday" }, now, "Europe/Kiev")).toEqual({
      value: "2027-03-29",
    });
  });
});