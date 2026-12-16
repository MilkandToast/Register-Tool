// Records the sign-up and log-in walkthroughs for interns and classroom learners
// as phone-size videos with captions, plus a numbered screenshot of every step.
//
// It drives the real app pages against the stand-in Supabase in
// mock-supabase.mjs, with made-up people, so no real data is used or changed.
// See walkthroughs/README.md for how to run it.
//
//   node walkthroughs/record.mjs [outputDir]

import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:54329";
const OUT = resolve(process.argv[2] ?? "walkthroughs/output");
const PHONE = { width: 390, height: 844 };
const SLOW = Number(process.env.WALKTHROUGH_PACE ?? 1.5); // 1.5 = comfortable reading speed; 0.2 for a quick test run

// Made-up people for the recordings.
const INTERN = {
  firstName: "Thandi",
  surname: "Mokoena",
  man: "TM482",
  region: "Gauteng",
  location: "Midrand office",
  department: "IT Support",
  mentor: "Sipho Ndlovu",
  personalEmail: "thandi.m@gmail.com",
  email: "thandi.mokoena@tcmacademy.co.za",
  password: "Walkthrough2026",
};
const LEARNER = {
  firstName: "Lerato",
  surname: "Khumalo",
  employee: "TCM-1047",
  cellphone: "082 555 0147",
  email: "lerato.khumalo@example.com",
  password: "Walkthrough2026",
  classCode: "4729",
};

const pause = (ms) => new Promise((r) => setTimeout(r, ms * SLOW));
const mock = (path, body = {}) =>
  fetch(MOCK + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => {
    if (!r.ok) throw new Error(`${path} failed: ${r.status}`);
  });

// Draws the caption bar and the highlight ring on top of the page.
async function overlay(page, { step, text, box }) {
  await page.evaluate(
    ({ step, text, box }) => {
      let bar = document.getElementById("wt-caption");
      if (!bar) {
        bar = document.createElement("div");
        bar.id = "wt-caption";
        bar.style.cssText =
          "position:fixed;left:10px;right:10px;bottom:10px;z-index:2147483647;pointer-events:none;" +
          "background:rgba(15,23,42,.94);color:#fff;border-radius:14px;padding:12px 14px;" +
          "font:500 15px/1.35 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);" +
          "display:flex;gap:10px;align-items:flex-start";
        document.body.appendChild(bar);
      }
      // room to scroll the last button above the caption
      document.body.style.paddingBottom = "120px";
      bar.innerHTML = "";
      if (step) {
        const n = document.createElement("span");
        n.textContent = step;
        n.style.cssText =
          "flex:none;min-width:26px;height:26px;border-radius:13px;background:#f59e0b;color:#111827;" +
          "font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center;padding:0 6px";
        bar.appendChild(n);
      }
      const t = document.createElement("span");
      t.textContent = text;
      bar.appendChild(t);

      let ring = document.getElementById("wt-ring");
      if (!box) return ring?.remove();
      if (!ring) {
        ring = document.createElement("div");
        ring.id = "wt-ring";
        ring.style.cssText =
          "position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #f59e0b;border-radius:12px;" +
          "box-shadow:0 0 0 4px rgba(245,158,11,.25)";
        document.body.appendChild(ring);
      }
      Object.assign(ring.style, {
        left: `${box.x - 6}px`,
        top: `${box.y - 6}px`,
        width: `${box.width + 12}px`,
        height: `${box.height + 12}px`,
      });
    },
    { step, text, box },
  );
}

// One walkthrough = one browser window, one video and a folder of screenshots.
async function walkthrough(browser, name, title, run) {
  const dir = join(OUT, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({
    viewport: PHONE,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "en-ZA",
    timezoneId: "Africa/Johannesburg",
    colorScheme: "light",
    recordVideo: { dir, size: { width: PHONE.width * 2, height: PHONE.height * 2 } },
  });
  const page = await context.newPage();
  let shot = 0;
  let step = 0;

  const api = {
    page,
    // Show a caption (and ring an element), then save a numbered screenshot.
    async say(text, locator, { numbered = true, hold = 1800, screenshot = true } = {}) {
      let box = null;
      if (locator) {
        await locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.waitForTimeout(150);
        box = await locator.boundingBox();
      }
      if (numbered) step++;
      await overlay(page, { step: numbered ? String(step) : "", text, box });
      await page.waitForTimeout(200);
      if (screenshot) await api.screenshot();
      await pause(hold);
    },
    async screenshot() {
      shot++;
      await page.screenshot({ path: join(dir, `${String(shot).padStart(2, "0")}.png`) });
    },
    async type(locator, value, text) {
      await api.say(text, locator, { hold: 500, screenshot: false });
      await locator.click();
      await locator.pressSequentially(value, { delay: 55 * SLOW });
      await pause(400);
      await api.screenshot(); // shows the filled-in box
    },
    async tap(locator, text) {
      await api.say(text, locator, { hold: 900 });
      await overlay(page, { step: String(step), text, box: null });
      await locator.click();
    },
    async sign(locator, text) {
      await api.say(text, locator, { hold: 500, screenshot: false });
      const b = await locator.boundingBox();
      const at = (fx, fy) => [b.x + b.width * fx, b.y + b.height * fy];
      const strokes = [
        [[0.15, 0.62], [0.2, 0.35], [0.26, 0.66], [0.33, 0.38], [0.4, 0.64], [0.47, 0.5]],
        [[0.5, 0.56], [0.58, 0.4], [0.64, 0.62], [0.72, 0.42], [0.8, 0.58], [0.86, 0.48]],
      ];
      for (const s of strokes) {
        await page.mouse.move(...at(...s[0]));
        await page.mouse.down();
        for (const p of s.slice(1)) await page.mouse.move(...at(...p), { steps: 8 });
        await page.mouse.up();
      }
      await pause(500);
      await api.screenshot();
    },
  };

  await page.goto(`${APP}/login`);
  await api.say(title, null, { numbered: false, hold: 2500 });
  await run(api);
  await pause(1500);
  const video = page.video();
  await context.close();
  const webm = await video.path();
  renameSync(webm, join(dir, `${name}.webm`));
  // MP4 plays everywhere (WhatsApp, PowerPoint, phones).
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", join(dir, `${name}.webm`), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-movflags", "+faststart", join(dir, `${name}.mp4`)]);
  rmSync(join(dir, `${name}.webm`));
  console.log(`${name}: ${readdirSync(dir).length - 1} screenshots + video`);
}

async function main() {
  await mock("/__mock/reset");
  const browser = await chromium.launch();

  await walkthrough(browser, "1-intern-sign-up", "Interns: how to create your account", async ({ page, say, type, tap, screenshot }) => {
    await tap(page.getByRole("link", { name: "Create an account" }), "Open the app and tap Create an account.");
    await tap(page.getByRole("button", { name: /Workplace intern/ }), "Choose Workplace intern.");
    await type(page.getByLabel("Name", { exact: true }), INTERN.firstName, "Type your name.");
    await type(page.getByLabel("Surname"), INTERN.surname, "Type your surname.");
    await type(page.getByLabel("MAN number"), INTERN.man, "Type your MAN number. It is exactly 5 characters, for example AB123.");
    await tap(page.getByRole("button", { name: "Next" }), "Tap Next.");
    await say("Choose your region.", page.getByLabel("Region"), { hold: 600, screenshot: false });
    await page.getByLabel("Region").selectOption({ label: INTERN.region });
    await pause(600);
    await screenshot();
    await type(page.getByLabel("Location"), INTERN.location, "Type the site or town where you work.");
    await type(page.getByLabel("Department"), INTERN.department, "Type your department.");
    await type(page.getByLabel("Manager or mentor's name"), INTERN.mentor, "Type your manager or mentor's name (not their MAN number).");
    await tap(page.getByRole("button", { name: "Next" }), "Tap Next.");
    await say("Only TCM work emails are accepted: @tcmacademy.co.za or @tcm.co.za.", page.locator("#email-rule"));
    await type(page.getByLabel("TCM work email"), INTERN.personalEmail, "Type your work email.");
    await say("A personal email like Gmail is not accepted. The app tells you straight away.", page.getByText("is not a TCM work email"), { hold: 2500 });
    await page.getByLabel("TCM work email").fill("");
    await type(page.getByLabel("TCM work email"), INTERN.email, "Use your TCM work email instead.");
    await type(page.getByLabel("Password", { exact: true }), INTERN.password, "Choose a password: at least 10 characters, with letters and numbers.");
    await type(page.getByLabel("Confirm password"), INTERN.password, "Type the same password again.");
    await tap(page.getByRole("checkbox"), "Read the privacy policy, then tick the box to accept it.");
    await tap(page.getByRole("button", { name: "Create account" }), "Tap Create account.");
    await page.waitForURL("**/intern");
    await say(
      "Done! Your account is ready. If your email and MAN number are on the TCM intern list, you can sign in for today straight away.",
      page.getByText("You haven't signed in yet today"),
      { hold: 3500 },
    );
  });

  await walkthrough(browser, "2-intern-log-in-and-sign", "Interns: how to log in and sign in for the day", async ({ page, say, type, tap, sign }) => {
    await type(page.getByLabel("Email"), INTERN.email, "Type your TCM work email.");
    await type(page.getByLabel("Password"), INTERN.password, "Type your password.");
    await tap(page.getByRole("button", { name: "Log in" }), "Tap Log in.");
    await page.waitForURL("**/intern");
    await say("This screen shows that you haven't signed in yet today.", page.getByText("You haven't signed in yet today"));
    await tap(page.getByRole("checkbox"), "Tick the box to confirm you are at work today and signing for yourself.");
    await sign(page.locator("canvas"), "Sign in the box with your finger. Undo or Clear if you need to start again.");
    await tap(page.getByRole("button", { name: "I'm present today" }), "Tap I'm present today.");
    await page.getByText("You're marked present today").first().waitFor();
    await page.waitForTimeout(1500); // let the page refresh settle
    await say("You're marked present. Do this every work day. There is no code and no location check for interns.", page.getByText("You're marked present today").first(), { hold: 3500 });
  });

  await walkthrough(browser, "3-learner-sign-up", "Classroom learners: how to create your account", async ({ page, say, type, tap }) => {
    await tap(page.getByRole("link", { name: "Create an account" }), "Open the app and tap Create an account.");
    await tap(page.getByRole("button", { name: /Classroom learner/ }), "Choose Classroom learner.");
    await type(page.getByLabel("Name", { exact: true }), LEARNER.firstName, "Type your name.");
    await type(page.getByLabel("Surname"), LEARNER.surname, "Type your surname.");
    await type(page.getByLabel("Employee number"), LEARNER.employee, "Type your employee number. It must match TCM records.");
    await type(page.getByLabel("Cellphone number"), LEARNER.cellphone, "Type your cellphone number.");
    await tap(page.getByRole("button", { name: "Next" }), "Tap Next.");
    await type(page.getByLabel("Email"), LEARNER.email, "Type your email address.");
    await type(page.getByLabel("Password", { exact: true }), LEARNER.password, "Choose a password: at least 10 characters, with letters and numbers.");
    await type(page.getByLabel("Confirm password"), LEARNER.password, "Type the same password again.");
    await tap(page.getByRole("checkbox"), "Read the privacy policy, then tick the box to accept it.");
    await tap(page.getByRole("button", { name: "Create account" }), "Tap Create account.");
    await page.waitForURL("**/student");
    await say(
      "Your account is created. Wait for an administrator to approve it and put you in your class before you can sign.",
      page.getByText("Your account isn't approved yet"),
      { hold: 3500 },
    );
  });

  // Behind the scenes: the administrator approves Lerato and the facilitator opens today's register.
  await mock("/__mock/approve", { email: LEARNER.email, classCode: "SYS" });
  await mock("/__mock/open-register", { classCode: "SYS", code: LEARNER.classCode });

  await walkthrough(browser, "4-learner-log-in-and-sign", "Classroom learners: how to log in and sign the register", async ({ page, say, type, tap, sign }) => {
    await type(page.getByLabel("Email"), LEARNER.email, "Type your email address.");
    await type(page.getByLabel("Password"), LEARNER.password, "Type your password.");
    await tap(page.getByRole("button", { name: "Log in" }), "Tap Log in.");
    await page.waitForURL("**/student");
    await say("When your facilitator opens the register, it shows Register open.", page.getByText("Register open"));
    await type(page.getByLabel("Classroom code"), LEARNER.classCode, "Type the 4-digit code your facilitator shows in class. It changes every 10 minutes.");
    await tap(page.getByRole("checkbox"), "Tick the box to confirm you are in class and signing for yourself.");
    await sign(page.locator("canvas"), "Sign in the box with your finger. Undo or Clear if you need to start again.");
    await tap(page.getByRole("button", { name: "Sign register" }), "Tap Sign register.");
    await page.getByText("You're in for today").first().waitFor();
    await page.waitForTimeout(1500); // let the page refresh settle
    await say("You're signed in for today. The time you signed is shown on the card.", page.getByText("You're in for today").first(), { hold: 3500 });
  });

  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
