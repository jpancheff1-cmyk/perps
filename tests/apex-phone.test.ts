import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

function read(file: string) {
  return fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
}

test("phone Apex layout uses dvh and leaves the 1280px desktop shell alone", () => {
  const css = read("app/apex/apex.css");
  const split = css.indexOf("@media (max-width: 767px), (max-width: 1279px) and (max-height: 560px)");
  assert.ok(split > 0);
  const desktop = css.slice(0, split);
  const phone = css.slice(split);
  assert.match(desktop, /\.apex \{[^}]*min-width:\s*1280px/);
  assert.match(desktop, /\.apex \{[^}]*height:\s*100vh/);
  assert.equal(desktop.includes("100dvh"), false);
  assert.equal(desktop.includes(".nav-toggle"), true);
  // 18 Dec 2026: desktop menu is a dropdown behind the 3-line button; the page uses the full width.
  assert.match(desktop, /\.nav-toggle \{[^}]*display:\s*inline-grid/);
  assert.match(desktop, /\.apex \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(desktop, /\.sidebar \{[^}]*position:\s*absolute[^}]*visibility:\s*hidden/);
  assert.match(desktop, /\.apex\.nav-open \.sidebar \{[^}]*visibility:\s*visible/);
  // 18 Dec 2026: Open Positions header row is frozen while the rows scroll.
  assert.match(desktop, /\.table th \{[^}]*position:\s*sticky[^}]*top:\s*0[^}]*background:\s*var\(--card\)/);

  assert.match(phone, /100dvh/);
  assert.match(phone, /min-width:\s*0/);
  assert.match(phone, /env\(safe-area-inset-bottom\)/);
  assert.match(phone, /env\(safe-area-inset-top\)/);
  assert.match(phone, /overflow-x:\s*auto/);
  assert.match(phone, /position:\s*sticky/);
  const sizes = [...phone.matchAll(/font-size:\s*(\d+)px/g)].map((match) => Number(match[1]));
  assert.ok(sizes.length > 0);
  assert.ok(sizes.every((size) => size >= 12), `phone font sizes ${sizes.join(",")}`);

  const dash = read("components/apex/dashboard.tsx");
  assert.match(dash, /className="nav-toggle"/);
  assert.match(dash, /aria-controls="mission-nav"/);
  assert.match(dash, /id="mission-nav"/);
  assert.match(dash, /Crypto Matrix/);
  assert.match(dash, /CLIENT_POLL_MS/);
  assert.match(dash, /Open Positions/);
  assert.equal(dash.includes("Signal watch"), false);

  const layout = read("app/layout.tsx");
  assert.match(layout, /width:\s*"device-width"/);
  assert.match(layout, /initialScale:\s*1/);
  assert.match(layout, /viewportFit:\s*"cover"/);
  assert.match(layout, /interactiveWidget:\s*"resizes-content"/);
  assert.equal(layout.includes("maximumScale"), false);
  assert.equal(layout.includes("userScalable"), false);
});
