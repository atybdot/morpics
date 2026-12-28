import { describe, expect, it, vi } from "vitest";
import { usageHelpers } from "./usage";

const usageRow = {
  id: "usage-1",
  userId: "user-1",
  transformations: 10,
  storage: 20,
  cache: 30,
  buckets: 1,
  seats: [{ orgId: "org-1", members: 1 }],
  bandwidth: 40,
  cycleStart: new Date("2026-01-01"),
  cycleEnd: new Date("2026-02-01"),
  updatedAt: new Date("2026-01-01"),
};

describe("checkAllMetricsWithUsage", () => {
  it("returns the same report as checkAllMetrics without calling getUsage", async () => {
    const getUsage = vi
      .spyOn(usageHelpers, "getUsage")
      .mockResolvedValue(usageRow);
    const fromDb = await usageHelpers.checkAllMetrics({
      userId: "user-1",
      userTier: "free",
    });
    expect(getUsage).toHaveBeenCalledTimes(1);

    getUsage.mockClear();
    const fromUsage = usageHelpers.checkAllMetricsWithUsage({
      usage: usageRow,
      userTier: "free",
    });
    expect(getUsage).not.toHaveBeenCalled();
    expect(fromUsage).toEqual(fromDb);
    expect(fromUsage.transformations).toEqual({
      allowed: true,
      current: 10,
      max: 1000,
      remaining: 990,
    });
    expect(fromUsage.seats).toEqual({
      allowed: false,
      seats: [{ orgId: "org-1", members: 1 }],
      maxPerOrg: 1,
    });
    getUsage.mockRestore();
  });

  it("treats a missing usage snapshot as zero", () => {
    const report = usageHelpers.checkAllMetricsWithUsage({
      usage: undefined,
      userTier: "free",
    });
    expect(report.storage).toEqual({
      allowed: true,
      current: 0,
      max: 512 * 1024 * 1024,
      remaining: 512 * 1024 * 1024,
    });
    expect(report.seats).toEqual({
      allowed: true,
      seats: [],
      maxPerOrg: 1,
    });
  });
});

describe("seats limit comparison consistency", () => {
  it("agrees across canUseWithUsage, checkAllMetricsWithUsage, and checkOrgSeatsLimit", async () => {
    const getUsage = vi
      .spyOn(usageHelpers, "getUsage")
      .mockResolvedValue(usageRow);
    for (const members of [0, 1, 2, 3]) {
      const snapshot = {
        ...usageRow,
        seats: [{ orgId: "org-1", members }],
      };
      getUsage.mockResolvedValue(snapshot);
      const canUse = usageHelpers.canUseWithUsage({
        usage: snapshot,
        metric: "seats",
        userTier: "free",
      });
      const metrics = usageHelpers.checkAllMetricsWithUsage({
        usage: snapshot,
        userTier: "free",
      });
      const canAdd = await usageHelpers.checkOrgSeatsLimit({
        userId: "user-1",
        orgId: "org-1",
        userTier: "free",
      });
      const expected = members < 1;
      expect(canUse, `members=${members} canUse`).toBe(expected);
      expect(
        (metrics.seats as { allowed: boolean }).allowed,
        `members=${members} metrics`,
      ).toBe(expected);
      expect(canAdd, `members=${members} canAdd`).toBe(expected);
    }
    getUsage.mockRestore();
  });
});
