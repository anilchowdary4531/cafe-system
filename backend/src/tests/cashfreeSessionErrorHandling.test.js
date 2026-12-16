import test from "node:test";
import assert from "node:assert/strict";
import { createCashfreePaymentSession } from "../services/cashfree.service.js";
import { Cashfree } from "cashfree-pg";

test("Cashfree service maps 401 auth errors, fetch failed network errors, and timeouts into structured messages", async () => {
  const prevId = process.env.CASHFREE_CLIENT_ID;
  const prevSecret = process.env.CASHFREE_CLIENT_SECRET;
  const prevEnv = process.env.CASHFREE_ENV;
  const origPgCreate = Cashfree.prototype.PGCreateOrder;
  const origFetch = globalThis.fetch;

  try {
    process.env.CASHFREE_CLIENT_ID = "TEST_CLIENT_ID";
    process.env.CASHFREE_CLIENT_SECRET = "TEST_CLIENT_SECRET";
    process.env.CASHFREE_ENV = "SANDBOX";

    // 1. 401 from Cashfree SDK -> 502 CASHFREE_AUTH_FAILED (no fetch fallback)
    let fetchCalled = false;
    globalThis.fetch = async () => {
      fetchCalled = true;
      throw new TypeError("fetch failed");
    };
    Cashfree.prototype.PGCreateOrder = async () => {
      const err = new Error("Request failed with status code 401");
      err.response = { status: 401, data: { message: "authentication Failed" } };
      throw err;
    };

    await assert.rejects(
      () => createCashfreePaymentSession({ orderId: 101, amount: 120 }),
      (err) => err.statusCode === 502 && err.code === "CASHFREE_AUTH_FAILED" && !err.message.includes("fetch failed")
    );
    assert.equal(fetchCalled, false);

    // 2. SDK transport error + REST fetch failed -> 503 CASHFREE_UNREACHABLE (never "fetch failed")
    Cashfree.prototype.PGCreateOrder = async () => {
      throw new Error("Socket hang up");
    };
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };

    await assert.rejects(
      () => createCashfreePaymentSession({ orderId: 102, amount: 120 }),
      (err) => err.statusCode === 503 && err.code === "CASHFREE_UNREACHABLE" && !err.message.toLowerCase().includes("fetch failed")
    );

    // 3. TimeoutError -> 504 CASHFREE_TIMEOUT
    globalThis.fetch = async () => {
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    };

    await assert.rejects(
      () => createCashfreePaymentSession({ orderId: 103, amount: 120 }),
      (err) => err.statusCode === 504 && err.code === "CASHFREE_TIMEOUT"
    );
  } finally {
    Cashfree.prototype.PGCreateOrder = origPgCreate;
    globalThis.fetch = origFetch;
    process.env.CASHFREE_CLIENT_ID = prevId;
    process.env.CASHFREE_CLIENT_SECRET = prevSecret;
    process.env.CASHFREE_ENV = prevEnv;
  }
});
