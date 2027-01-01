import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const SCRIPT = path.resolve("scripts/check-versions.mjs");
const VER = "2.0.0";

function writeFile(root: string, rel: string, content: string): void {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
}

function createFixture(version = VER): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ag-versions-"));
    writeFile(
        root,
        "package.json",
        JSON.stringify({ name: "agentguard-mcp", version, mcpName: "io.github.acme/agentguard" })
    );
    writeFile(
        root,
        "package-lock.json",
        JSON.stringify({ name: "agentguard-mcp", version, packages: { "": { version } } })
    );
    writeFile(
        root,
        "server.json",
        JSON.stringify({
            name: "io.github.acme/agentguard",
            version,
            packages: [{ registryType: "npm", identifier: "agentguard-mcp", version }],
        })
    );
    writeFile(root, "sdk/python/pyproject.toml", `[project]\nversion = "${version}"\n`);
    writeFile(root, "sdk/python/agentguard/__init__.py", `__version__ = "${version}"\n`);
    writeFile(root, "sdk/python/agentguard/client.py", `"""AgentGuard MCP v${version}."""\n`);
    writeFile(root, "sdk/python/agentguard/async_client.py", `"""AgentGuard MCP v${version}."""\n`);
    writeFile(root, "sdk/python/tests/test_sdk.py", `self.assertEqual(__version__, "${version}")\n`);
    writeFile(root, "src/index.ts", `export const SERVER_VERSION = PACKAGE_VERSION;\n`);
    writeFile(
        root,
        "public/admin.html",
        `<title>Admin Console v${version}</title><span class="badge-v3">v${version} Enterprise</span>\n`
    );
    return root;
}

function runCheck(root: string, tag = `v${VER}`) {
    return spawnSync(process.execPath, [SCRIPT, "--root", root, "--tag", tag], {
        encoding: "utf8",
    });
}

test("check-versions exits 0 when all manifests and tag match", () => {
    const root = createFixture();
    try {
        const res = runCheck(root);
        assert.equal(res.status, 0, res.stderr);
        assert.match(res.stdout, /OK: All/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

const DRIFT_CASES: ReadonlyArray<readonly [string, (r: string) => void]> = [
    [
        "package.json",
        (r) =>
            writeFile(
                r,
                "package.json",
                JSON.stringify({
                    name: "agentguard-mcp",
                    version: "1.9.9",
                    mcpName: "io.github.acme/agentguard",
                })
            ),
    ],
    ["src/index.ts", (r) => writeFile(r, "src/index.ts", `export const SERVER_VERSION = "1.9.9";\n`)],
    [
        "package-lock.json",
        (r) =>
            writeFile(
                r,
                "package-lock.json",
                JSON.stringify({ version: "1.9.9", packages: { "": { version: VER } } })
            ),
    ],
    [
        "server.json",
        (r) =>
            writeFile(
                r,
                "server.json",
                JSON.stringify({
                    name: "io.github.acme/agentguard",
                    version: "1.9.9",
                    packages: [{ registryType: "npm", identifier: "agentguard-mcp", version: VER }],
                })
            ),
    ],
    [
        "sdk/python/pyproject.toml",
        (r) => writeFile(r, "sdk/python/pyproject.toml", `[project]\nversion = "1.9.9"\n`),
    ],
    [
        "sdk/python/agentguard/__init__.py",
        (r) => writeFile(r, "sdk/python/agentguard/__init__.py", `__version__ = "1.9.9"\n`),
    ],
    [
        "public/admin.html",
        (r) =>
            writeFile(
                r,
                "public/admin.html",
                `<title>Admin Console v1.9.9</title><span class="badge-v3">v${VER} Enterprise</span>\n`
            ),
    ],
];

for (const [label, mutate] of DRIFT_CASES) {
    test(`check-versions fails fast on ${label} drift`, () => {
        const root = createFixture();
        try {
            mutate(root);
            const res = runCheck(root);
            assert.notEqual(res.status, 0);
            assert.match(res.stderr, /FAIL:/);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
}

test("check-versions fails fast on mismatched --tag", () => {
    const root = createFixture();
    try {
        const res = runCheck(root, "v9.9.9");
        assert.notEqual(res.status, 0);
        assert.match(res.stderr, /git tag/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
