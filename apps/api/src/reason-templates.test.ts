import assert from "node:assert/strict";
import { test } from "node:test";
import { REPORT_REASONS } from "@mortero/shared/reports";
import {
  LIFT_TEMPLATES, MINOR_SUSPEND_TEMPLATES, REASON_MAX, REMOVE_GROUP_TEMPLATES, REPLY_TEMPLATES, splitTemplates, SUSPEND_TEMPLATES, UPHOLD_TEMPLATES,
} from "@mortero/shared/reasonTemplates";

test("las plantillas de moderación entran en los topes, no se repiten y no delatan a quien reportó", () => {
  const suspend = [...SUSPEND_TEMPLATES, ...MINOR_SUSPEND_TEMPLATES];
  for (const list of [suspend, REMOVE_GROUP_TEMPLATES, UPHOLD_TEMPLATES, LIFT_TEMPLATES, REPLY_TEMPLATES]) {
    assert.equal(new Set(list.map((t) => t.label)).size, list.length);
    for (const { label, text } of list) {
      assert.ok(text.trim().length >= 10 && text.length <= REASON_MAX, label);
    }
  }
  for (const { label, text } of [...suspend, ...UPHOLD_TEMPLATES, ...LIFT_TEMPLATES]) {
    assert.doesNotMatch(text, /te report|report(ó|aron)|delito|ilegal/i, label);
  }
});

test("cada motivo de reporte tiene plantillas propias, y van primero sin perder el resto", () => {
  const suspend = [...SUSPEND_TEMPLATES, ...MINOR_SUSPEND_TEMPLATES];
  for (const reason of REPORT_REASONS) {
    for (const list of [suspend, REMOVE_GROUP_TEMPLATES]) {
      const { suggested, others } = splitTemplates(list, reason);
      assert.ok(suggested.length > 0, reason);
      assert.equal(suggested.length + others.length, list.length);
    }
  }
  assert.deepEqual(splitTemplates(suspend).suggested, []);
});
