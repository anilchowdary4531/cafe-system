import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateBill, resolveRestaurantBillingConfig } from "../services/billingService.js";

describe("Tax Configuration Synchronization — Backend Authoritative Billing", () => {
  const items300 = [{ price: 300, qty: 1 }];

  it("returns ₹0.00 tax and ₹300.00 total when no taxes are configured (even if legacy taxEnabled was stale)", () => {
    const bill = calculateBill({
      items: items300,
      billingConfig: { taxes: [], charges: [], roundOff: false, allowTips: true },
      taxEnabled: true,
      taxPercent: 5,
    });

    assert.equal(bill.subtotal, 300);
    assert.equal(bill.tax, 0);
    assert.equal(bill.taxes.length, 0);
    assert.equal(bill.total, 300);
  });

  it("returns ₹15.00 tax and ₹315.00 total when 5% exclusive tax is configured", () => {
    const bill = calculateBill({
      items: items300,
      billingConfig: {
        taxes: [{ name: "GST", rate: 5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] }],
        charges: [],
        roundOff: false,
      },
    });

    assert.equal(bill.subtotal, 300);
    assert.equal(bill.tax, 15);
    assert.equal(bill.taxes.length, 1);
    assert.equal(bill.taxes[0].amount, 15);
    assert.equal(bill.total, 315);
  });

  it("returns ₹15.00 tax (₹7.50 CGST + ₹7.50 SGST) and ₹315.00 total when CGST 2.5% + SGST 2.5% are configured", () => {
    const bill = calculateBill({
      items: items300,
      billingConfig: {
        taxes: [
          { name: "CGST", rate: 2.5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] },
          { name: "SGST", rate: 2.5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] },
        ],
        charges: [],
        roundOff: false,
      },
    });

    assert.equal(bill.subtotal, 300);
    assert.equal(bill.tax, 15);
    assert.equal(bill.taxes.length, 2);
    assert.equal(bill.taxes[0].name, "CGST");
    assert.equal(bill.taxes[0].amount, 7.5);
    assert.equal(bill.taxes[1].name, "SGST");
    assert.equal(bill.taxes[1].amount, 7.5);
    assert.equal(bill.total, 315);
  });

  it("isolates tax configurations between different restaurants", () => {
    const restA = {
      id: 1,
      billingConfig: { taxes: [], charges: [] },
      taxEnabled: false,
      defaultTaxPercent: 0,
    };
    const restB = {
      id: 2,
      billingConfig: {
        taxes: [{ name: "GST", rate: 5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] }],
        charges: [],
      },
    };

    const billA = calculateBill({ items: items300, billingConfig: resolveRestaurantBillingConfig(restA) });
    const billB = calculateBill({ items: items300, billingConfig: resolveRestaurantBillingConfig(restB) });

    assert.equal(billA.tax, 0);
    assert.equal(billA.total, 300);
    assert.equal(billB.tax, 15);
    assert.equal(billB.total, 315);
  });
});
