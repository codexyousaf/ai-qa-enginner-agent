import fs from "node:fs";
import path from "node:path";
import type { RunReport } from "./types.ts";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function severityBadge(severity: string): string {
  const colors: Record<string, string> = {
    high: "background:#fee2e2;color:#991b1b;border:1px solid #fecaca;",
    medium: "background:#fef3c7;color:#92400e;border:1px solid #fde68a;",
    low: "background:#e0f2fe;color:#075985;border:1px solid #bae6fd;",
  };
  const style = colors[severity] || colors.medium;
  return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;text-transform:uppercase;${style}">${escapeHtml(severity)}</span>`;
}

/**
 * Read screenshot bytes as base64 so the generated HTML file stays 100% self-contained
 * when shared or opened offline.
 */
function readScreenshotBase64(screenshotBase64: string | null, screenshotPath: string | null): string | null {
  if (screenshotBase64) return screenshotBase64;
  if (screenshotPath && fs.existsSync(screenshotPath)) {
    return fs.readFileSync(screenshotPath).toString("base64");
  }
  return null;
}

/**
 * Build a self-contained HTML bug report with base64 screenshots embedded directly.
 */
export function buildReport(run: RunReport, outPath: string): string {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  // Only failed tests become bug cards; passing tests remain visible in the summary table below.
  const failedTests = run.tests.filter((t) => t.verdict.verdict === "fail");

  const summaryRows = run.tests
    .map((entry, idx) => {
      const isFail = entry.verdict.verdict === "fail";
      const badge = isFail
        ? `<span style="color:#b91c1c;font-weight:700;">FAIL</span>`
        : `<span style="color:#15803d;font-weight:700;">PASS</span>`;
      return `<tr>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb;">${idx + 1}</td>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb;font-weight:600;">${escapeHtml(entry.test.name)}</td>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb;">${badge}</td>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb;">${isFail ? severityBadge(entry.verdict.severity) : "-"}</td>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb;">${escapeHtml(entry.verdict.reason)}</td>
      </tr>`;
    })
    .join("\n");

  const bugCards =
    failedTests.length === 0
      ? `<p style="padding:16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;color:#166534;">No bugs detected in this run.</p>`
      : failedTests
          .map((entry, idx) => {
            const stepsHtml = entry.test.steps
              .map(
                (s) =>
                  `<li><code>${escapeHtml(s.action)}</code> ${s.selector ? `<code>${escapeHtml(s.selector)}</code>` : ""} ${s.value !== undefined ? `= "${escapeHtml(s.value)}"` : ""}</li>`
              )
              .join("");

            const b64 = readScreenshotBase64(entry.result.screenshot_base64, entry.result.screenshot);
            const screenshotHtml = b64
              ? `<div style="margin-top:12px;">
                  <div style="font-size:12px;color:#6b7280;margin-bottom:4px;">Final Page Screenshot</div>
                  <img src="data:image/png;base64,${b64}" alt="Screenshot for ${escapeHtml(entry.test.name)}" style="max-width:100%;border:1px solid #d1d5db;border-radius:6px;" />
                </div>`
              : "";

            return `<article style="background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;padding:20px;margin-bottom:20px;box-shadow:0 1px 3px rgba(0,0,0,0.05);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px;">
                <h3 style="margin:0;font-size:18px;color:#111827;">Bug #${idx + 1}: ${escapeHtml(entry.test.name)}</h3>
                ${severityBadge(entry.verdict.severity)}
              </div>
              <p style="margin:8px 0;"><strong>Expected:</strong> ${escapeHtml(entry.test.expected)}</p>
              <p style="margin:8px 0;"><strong>Actual:</strong> ${escapeHtml(entry.verdict.reason)}</p>
              <div style="margin:10px 0;">
                <strong>Steps to Reproduce:</strong>
                <ol style="margin:6px 0 0 20px;padding:0;">${stepsHtml}</ol>
              </div>
              ${screenshotHtml}
            </article>`;
          })
          .join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI QA Engineer Report - ${escapeHtml(run.id)}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#1e293b;margin:0;padding:32px 16px;">
  <div style="max-width:960px;margin:0 auto;">
    <header style="margin-bottom:24px;border-bottom:1px solid #e2e8f0;padding-bottom:16px;">
      <h1 style="margin:0 0 6px 0;font-size:26px;">AI QA Engineer — Bug Report</h1>
      <div style="color:#475569;font-size:14px;">
        Target URL: <code>${escapeHtml(run.url)}</code> &bull; Started: ${escapeHtml(run.started)} &bull; Duration: ${(run.duration_ms / 1000).toFixed(1)}s
      </div>
    </header>

    <section style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:24px;">
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:14px;">
        <div style="font-size:12px;color:#64748b;">Tests Run</div>
        <div style="font-size:24px;font-weight:700;">${run.summary.total}</div>
      </div>
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:14px;">
        <div style="font-size:12px;color:#64748b;">Bugs Found</div>
        <div style="font-size:24px;font-weight:700;color:#dc2626;">${run.summary.failed}</div>
      </div>
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:14px;">
        <div style="font-size:12px;color:#64748b;">Passed</div>
        <div style="font-size:24px;font-weight:700;color:#16a34a;">${run.summary.passed}</div>
      </div>
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:14px;">
        <div style="font-size:12px;color:#64748b;">High Severity</div>
        <div style="font-size:24px;font-weight:700;color:#991b1b;">${run.summary.high}</div>
      </div>
    </section>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:20px;margin-bottom:10px;">Detected Bugs (${failedTests.length})</h2>
      <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;padding:10px 14px;margin-bottom:16px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;font-size:12px;color:#475569;">
        <strong style="color:#1e293b;">Severity Legend:</strong>
        <span>${severityBadge("high")} Critical crash, security bypass, or data loss</span>
        <span>${severityBadge("medium")} Broken workflow, wrong logic, or state desync</span>
        <span>${severityBadge("low")} Minor UI, copy, or visual layout issue</span>
      </div>
      ${bugCards}
    </section>

    <section>
      <h2 style="font-size:20px;margin-bottom:12px;">All Test Cases</h2>
      <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;font-size:14px;">
        <thead>
          <tr style="background:#f1f5f9;text-align:left;">
            <th style="padding:10px;border-bottom:1px solid #e2e8f0;">#</th>
            <th style="padding:10px;border-bottom:1px solid #e2e8f0;">Test Case</th>
            <th style="padding:10px;border-bottom:1px solid #e2e8f0;">Verdict</th>
            <th style="padding:10px;border-bottom:1px solid #e2e8f0;">Severity</th>
            <th style="padding:10px;border-bottom:1px solid #e2e8f0;">Judge Reason</th>
          </tr>
        </thead>
        <tbody>
          ${summaryRows}
        </tbody>
      </table>
    </section>
  </div>
</body>
</html>`;

  fs.writeFileSync(outPath, html, "utf-8");
  return outPath;
}
