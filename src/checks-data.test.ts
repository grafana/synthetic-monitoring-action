import { test } from "node:test";
import assert from "node:assert/strict";
import { type CheckDoc, applyScopeFilter, isScopeFilterActive } from "./checks-data.js";

function check(name: string, spec: Partial<CheckDoc["spec"]> = {}): CheckDoc {
  return {
    apiVersion: "syntheticmonitoring.ext.grafana.app/v1alpha1",
    kind: "Check",
    metadata: { name },
    spec: { job: name, target: "https://example.com", frequency: 60000, timeout: 5000, enabled: true, settings: {}, ...spec },
  };
}

const names = (docs: CheckDoc[]) => docs.map((d) => d.metadata.name);

test("folder filter keeps only checks in that folder", () => {
  const docs = [
    check("in-folder", { folderUid: "abc123" }),
    check("other-folder", { folderUid: "zzz999" }),
    check("default-folder", { folderUid: "" }),
    check("no-folder"),
  ];
  assert.deepEqual(names(applyScopeFilter(docs, { folderUid: "abc123" })), ["in-folder"]);
});

test("folder filter combines with label and target filters (AND)", () => {
  const docs = [
    check("match", { folderUid: "abc123", target: "https://dev.example.com", labels: [{ name: "env", value: "dev" }] }),
    check("wrong-label", { folderUid: "abc123", target: "https://dev.example.com", labels: [{ name: "env", value: "prod" }] }),
    check("wrong-target", { folderUid: "abc123", target: "https://other.com", labels: [{ name: "env", value: "dev" }] }),
    check("wrong-folder", { folderUid: "zzz999", target: "https://dev.example.com", labels: [{ name: "env", value: "dev" }] }),
  ];
  const filter = { folderUid: "abc123", label: "env=dev", targetContains: "dev.example.com" };
  assert.deepEqual(names(applyScopeFilter(docs, filter)), ["match"]);
});

test("folder filter alone makes the scope active", () => {
  assert.equal(isScopeFilterActive({}), false);
  assert.equal(isScopeFilterActive({ folderUid: "abc123" }), true);
});
