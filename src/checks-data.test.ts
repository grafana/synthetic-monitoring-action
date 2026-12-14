import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CheckDoc, decodeLiveScripts, loadLiveChecks, stringifyCheckDocs } from "./checks-data.js";

function check(name: string, settings: Record<string, unknown> = { http: {} }): CheckDoc {
  return {
    apiVersion: "syntheticmonitoring.ext.grafana.app/v1alpha1",
    kind: "Check",
    metadata: { name },
    spec: { job: name, target: "https://example.com", frequency: 60000, timeout: 5000, enabled: true, settings },
  };
}

const script = "import { browser } from 'k6/browser';\nexport default async function () {}\n";
const b64 = Buffer.from(script).toString("base64");

test("decodeLiveScripts decodes base64 browser and scripted scripts", () => {
  const [browser, scripted] = decodeLiveScripts([
    check("b", { browser: { script: b64 } }),
    check("s", { scripted: { script: b64 } }),
  ]);
  assert.equal((browser!.spec.settings.browser as { script: string }).script, script);
  assert.equal((scripted!.spec.settings.scripted as { script: string }).script, script);
});

test("decodeLiveScripts leaves plain-text scripts and other check types alone", () => {
  const [plain, http] = decodeLiveScripts([check("p", { browser: { script } }), check("h", { http: { method: "GET" } })]);
  assert.equal((plain!.spec.settings.browser as { script: string }).script, script);
  assert.deepEqual(http!.spec.settings, { http: { method: "GET" } });
});

// A fake gcx that returns 50 checks unless asked for --limit 0, like the real one.
function withFakeGcx(total: number, fn: (logFile: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "sm-action-gcx-"));
  const listFile = join(dir, "list.yaml");
  const logFile = join(dir, "calls.log");
  const docs = Array.from({ length: total }, (_, i) =>
    check(`web-${i}`, { scripted: { script: Buffer.from(`// ${"x".repeat(2000)} ${i}`).toString("base64") } }),
  );
  writeFileSync(listFile, stringifyCheckDocs(docs));
  writeFileSync(
    join(dir, "gcx"),
    `#!/bin/sh\necho "$*" >> "${logFile}"\ncase "$*" in *"--limit 0"*) cat "${listFile}";; *) echo "[]";; esac\n`,
  );
  chmodSync(join(dir, "gcx"), 0o755);
  const saved = { PATH: process.env.PATH, file: process.env.SM_ACTION_LIVE_CHECKS_FILE };
  process.env.PATH = `${dir}:${process.env.PATH}`;
  delete process.env.SM_ACTION_LIVE_CHECKS_FILE;
  try {
    fn(logFile);
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.file !== undefined) process.env.SM_ACTION_LIVE_CHECKS_FILE = saved.file;
  }
}

test("loadLiveChecks asks gcx for every check and handles a list over 1 MiB", () => {
  // 600 checks with ~2.7 KB scripts each: past both the 50-check default and 1 MiB.
  withFakeGcx(600, () => {
    const live = loadLiveChecks();
    assert.equal(live.length, 600);
    assert.match((live[599]!.spec.settings.scripted as { script: string }).script, /^\/\/ x+ 599$/);
  });
});
