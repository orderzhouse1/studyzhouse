import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyIntegrationProcessEnv, hasIntegrationTestDatabase } from "../test/integrationEnv.js";
import { createWorld, ORIGIN } from "../test/professionalFixture.js";

const suite = hasIntegrationTestDatabase() ? describe : describe.skip;
/** Unused codes issued while the pepper was missing are keyed with JWT_ACCESS_SECRET and must survive pinning. */
suite("ACTIVATION_CODE_PEPPER compatibility (TEST_DATABASE_URL)", () => {
  let prisma: PrismaClient;
  let w: Awaited<ReturnType<typeof createWorld>>;
  let resetEnv: () => void;
  const base = "/api/v1";
  const JWT = "legacy-jwt-secret-for-this-test-only-0001";
  const use = (jwt: string, pepper?: string) => {
    process.env.JWT_ACCESS_SECRET = jwt;
    if (pepper === undefined) delete process.env.ACTIVATION_CODE_PEPPER;
    else process.env.ACTIVATION_CODE_PEPPER = pepper;
    resetEnv();
  };
  beforeAll(async () => {
    applyIntegrationProcessEnv();
    resetEnv = (await import("../config/env.js")).resetEnvCache;
    use(JWT);
    const app = (await import("../app.js")).createApp();
    prisma = (await import("../lib/prisma.js")).prisma;
    w = await createWorld(app, prisma, base);
  });
  afterAll(async () => prisma?.$disconnect());

  it("pinning the effective legacy value keeps old codes, also after a later JWT change; an unrelated value breaks them", async () => {
    const { hashActivationCode, normalizeActivationCode } = await import("../lib/activationCodeCrypto.js");
    const c = await w.course({ professional: false, policy: null, tasks: 0 });
    let n = 0;
    const issue = async () => {
      const code = `STUDY-T${String(Date.now()).slice(-3)}-X${String(n++).padStart(3, "0")}`;
      await prisma.activationCode.create({ data: { codeHash: hashActivationCode(normalizeActivationCode(code)), codePrefix: code, courseId: c.id, maxUses: 1, createdById: w.admin.id } });
      return code;
    };
    const legacy = [await issue(), await issue(), await issue()];
    const redeem = async (name: string, code: string) => {
      const s = await w.student(name);
      return (await s.agent.post(`${base}/student/activation-codes/redeem`).set("Origin", ORIGIN).send({ code })).status;
    };
    use(JWT, "an-unrelated-new-pepper-value-0000000001");
    expect(await redeem("pep-wrong", legacy[0]!)).toBe(400);
    use(JWT, JWT);
    expect(await redeem("pep-pinned", legacy[0]!)).toBe(200);
    const fresh = await issue();
    use("a-rotated-jwt-secret-for-this-test-00001", JWT);
    expect(await redeem("pep-rotated", legacy[1]!)).toBe(200);
    expect(await redeem("pep-fresh", fresh)).toBe(200);
    expect(await redeem("pep-reuse", fresh)).toBe(400);
    use("a-rotated-jwt-secret-for-this-test-00001");
    expect(await redeem("pep-unpinned", legacy[2]!)).toBe(400); // why pinning comes first
  });
});
