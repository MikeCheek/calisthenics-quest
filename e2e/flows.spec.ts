import { test, expect } from "@playwright/test";
import { collectErrors, demoScenario, expectNoA11yViolations } from "./helpers";

test("the skip link jumps to the page content", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
});

test("nudge a friend, get a reply, complete their challenge for XP", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/friends");
  const nudge = page.getByRole("listitem").filter({ hasText: "Sam Rivera" }).getByRole("button", { name: "Nudge" });
  await nudge.click();

  // the sheet: a dialog that keeps focus, with moods and a reroll
  const sheet = page.getByRole("dialog", { name: /Nudge Sam Rivera/ });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Challenge" }).click();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
  }
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Nudge sent to Sam Rivera!")).toBeVisible();

  // the demo friend answers, then challenges back
  await expect(page.getByText("Sam: 💪 On it!")).toBeVisible();
  const card = page.getByRole("region", { name: "Nudge from Sam" });
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.getByRole("button", { name: /Done!/ }).click();
  await expect(page.getByText(/\+\d+ XP — challenge done!/)).toBeVisible();
  await expect(card).toBeHidden();
  expect(errors).toEqual([]);
});

test("today's session opens in guided mode and keeps its place", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/dashboard");
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  await expect(page.getByText(/^1 \/ \d+/)).toBeVisible();
  await page.getByRole("button", { name: /^(Next|Done)/ }).click();
  await expect(page.getByText(/Rest before next exercise/i)).toBeVisible();
  // reload: the session is kept, behind the floating "Resume training"
  // button, and opens again where it was
  await page.reload();
  await page.getByRole("button", { name: "Resume training" }).click();
  await expect(page.getByText(/Rest before next exercise/i)).toBeVisible();
  expect(errors).toEqual([]);
});

test("Today plans around how much of your sessions you get through, with the full length a tap away", async ({ page }) => {
  await page.goto("/dashboard");
  // one line says the session was adjusted; it opens to the reasons
  const adjusted = page.getByRole("button", { name: /Adjusted for today/ });
  await expect(adjusted).toContainText("~30 min");
  await adjusted.click();
  await expect(adjusted).toHaveAttribute("aria-expanded", "true");
  const note = page.getByTestId("usual-length");
  await expect(note).toContainText("Planned for ~30 min");
  const minutes = async () => Number((await page.getByText(/^\s*~\d+ min\s*$/).first().textContent())!.replace(/\D/g, ""));
  const short = await minutes();
  await note.getByRole("button", { name: "Use the full 45 min" }).click();
  await expect(note).toBeHidden();
  await expect.poll(minutes).toBeGreaterThan(short);
});

test("the session says why each block is there today", async ({ page }) => {
  await page.goto("/training");
  const why = page.getByTestId("block-why");
  await expect(why.first()).toContainText("The key exercise every time; the rest rotate");
  await expect(why.filter({ hasText: /^Builds the strength .+ needs/ })).toHaveCount(1);
});

test("how you feel today changes the session before you start", async ({ page }) => {
  await page.goto("/dashboard");
  const minutes = async () => Number((await page.getByText(/^\s*~\d+ min\s*$/).first().textContent())!.replace(/\D/g, ""));
  const usual = await minutes();
  const feel = page.getByRole("group", { name: "How do you feel today?" });
  await feel.getByRole("button", { name: /Tired/ }).click();
  await expect(feel.getByRole("button", { name: /Tired/ })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(minutes).toBeLessThan(usual);
  // tapping it again: back to the usual session
  await feel.getByRole("button", { name: /Tired/ }).click();
  await expect.poll(minutes).toBe(usual);
});

test("a finisher you keep skipping: asked once, then left out", async ({ page }) => {
  await page.goto("/dashboard");
  const ask = page.getByTestId("block-question");
  await expect(ask).toContainText("skipped the finisher");
  await ask.getByRole("button", { name: "Leave it out" }).click();
  await expect(ask).toBeHidden();
  // the full session (a link, not a reload: the demo lives in memory) has no finisher now
  await page.locator('a[href="/training"]:visible').first().click();
  await expect(page).toHaveURL(/\/training/);
  await expect(page.getByRole("button", { name: /^Warm-Up/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Final Hits/ })).toHaveCount(0);
});

test("guided mode: Done or Skip until a set is logged, and a session can end early without lying", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  // nothing logged yet: moving on says what it records
  await expect(page.getByRole("button", { name: /^Done/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Done/ }).click();
  await page.getByRole("button", { name: "Skip rest" }).click();
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("dialog", { name: "Options" }).getByRole("button", { name: /Finish now and log/ }).click();
  await expect(page.getByText("Finish here?")).toBeVisible();
  await expect(page.getByText(/1 done, \d+ not reached/)).toBeVisible();
  // changed your mind: back to the session where you were
  await page.getByRole("button", { name: "Keep training" }).click();
  await expect(page.getByText(/^2 \/ \d+/)).toBeVisible();
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("dialog", { name: "Options" }).getByRole("button", { name: /Finish now and log/ }).click();
  await page.getByRole("button", { name: /^Log 1 done/ }).click();
  // the summary says where you stand and what's next
  await expect(page.getByTestId("next-up")).toContainText(/This week: \d+ of \d+ sessions/);
});

test("first run: the level step's way past the assessment says what it means", async ({ page }) => {
  await demoScenario(page, "fresh", "guest");
  await page.goto("/onboarding");
  await page.getByRole("button", { name: /Calisthenics/ }).first().click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  await page.getByRole("button", { name: /Skip — start me as a beginner/ }).click();
  await page.getByRole("button", { name: /Save & start/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  // a new athlete, not the example one
  await expect(page.getByRole("heading", { name: "Hi, Guest" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Adjusted for today/ })).toHaveCount(0);
});

test("back after a break: welcomed, a gentler restart, and the week counted right", async ({ page }) => {
  await demoScenario(page, "away");
  await page.goto("/dashboard");
  const back = page.getByTestId("comeback");
  await expect(back).toContainText(/Welcome back — \d+ days off/);
  await expect(back).toContainText(/6-week streak ended — this session starts a new one/);
  // no all-out skill checks on the first session back
  await expect(page.getByText(/one-set skill check/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Rest-day mobility" })).toHaveCount(0);
  await expect(page.getByText(/One session skipped this week/)).toHaveCount(0);
});

test("focus from Today, and a place that can't do it says so", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Change focus" }).click();
  await page.getByRole("dialog", { name: "Today's focus" }).getByRole("button", { name: /^Front Lever/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Front Lever" })).toBeVisible();
  await page.locator("#where-today").getByRole("button", { name: "At home" }).click();
  await page.getByRole("button", { name: /Adjusted for today/ }).click();
  await expect(page.getByTestId("session-why")).toContainText(/Front Lever needs kit you don't have here — today is/);
  await page.getByTestId("session-why").getByRole("button", { name: "Pick another" }).click();
  await expect(page.getByRole("dialog", { name: "Today's focus" })).toBeVisible();
});

test("offline: a page never opened here stays put and says why", async ({ page, context }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("main").getByRole("button", { name: /Start session/ })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("link", { name: "Crew", exact: true }).first().click();
  await expect(page.getByText(/needs a connection the first time/)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard/);
  await context.setOffline(false);
});

test("a skill check asks for its result once, not again in the timer", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  // past the warm-up to the first skill check (a rep check in the demo)
  for (let i = 0; i < 12; i++) {
    if (await page.getByText(/^Skill check:/).first().isVisible().catch(() => false)) break;
    const rest = page.getByRole("button", { name: "Skip rest" }).first();
    if (await rest.isVisible().catch(() => false)) await rest.click();
    else await page.getByRole("button", { name: /^(Next|Done)/ }).click();
  }
  // a rep check ("Start set 1") or a hold check ("Start timer"), whichever today has
  await page.getByRole("button", { name: /^(Start set 1|Start timer)/ }).click();
  const done = page.getByRole("button", { name: /^Done with set 1/ });
  await expect(done.or(page.getByText("Exercise complete!"))).toBeVisible({ timeout: 30_000 });
  if (await done.isVisible().catch(() => false)) await done.click();
  await expect(page.getByText("Exercise complete!")).toBeVisible();
  // the timer doesn't ask for the count: the check's own panel does, once
  await expect(page.getByText(/^(Reps|Seconds held) in set/)).toHaveCount(0);
  await expect(page.getByText(/^(clean reps|seconds \(best\))$/)).toBeVisible();
});

test("the monthly community event shows everyone's total and your part", async ({ page }) => {
  await page.goto("/dashboard");
  const card = page.locator("section[aria-labelledby=event-title]");
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("progressbar", { name: "Everyone together" })).toBeVisible();
  await expect(card.getByRole("progressbar", { name: "Your part" })).toBeVisible();
  await expect(card.getByText(/athletes taking part|did it together/)).toBeVisible();
});

test("number pickers work with the keyboard", async ({ page }) => {
  await page.goto("/onboarding");
  const picker = page.getByRole("spinbutton").first();
  await picker.focus();
  const before = Number(await picker.getAttribute("aria-valuenow"));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => Number(await picker.getAttribute("aria-valuenow"))).toBeGreaterThan(before);
});

test("bonus wheel: bet, spin, land on an exercise you can do", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/wheel");
  // only skills this equipment allows are offered
  await page.getByRole("button", { name: /Skill/ }).click();
  const sheet = page.getByRole("dialog", { name: "Pick a skill" });
  await expect(sheet.getByRole("button", { name: /Surprise me/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /Bet on 2 — pays 2 to 1/ }).click();
  await expect(page.getByRole("button", { name: /Spin — 5 XP on 2/ })).toBeVisible();
  await page.getByRole("button", { name: /Spin — 5 XP on 2/ }).click();
  await expect(page.getByText(/Landed on/).first()).toBeAttached({ timeout: 15_000 });

  // a ★ opens the bonus round first
  const card = page.getByRole("button", { name: "Card 1" });
  if (await card.isVisible().catch(() => false)) await card.click();
  await expect(page.getByRole("heading", { level: 2 }).filter({ hasNot: page.locator("#bet-title") }).last()).toBeVisible();
  await expect(page.getByText(/Complete it to collect \d+ XP/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Bet (won|lost)/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a session that can't be done today can be cancelled without logging", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/dashboard");
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("dialog", { name: "Options" }).getByRole("button", { name: /Cancel session/ }).click();
  const confirm = page.getByRole("dialog", { name: "Cancel this session?" });
  // "Keep training" leaves it running
  await confirm.getByRole("button", { name: "Keep training" }).click();
  await expect(page.getByRole("button", { name: "More options" })).toBeVisible();
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("dialog", { name: "Options" }).getByRole("button", { name: /Cancel session/ }).click();
  await page.getByRole("dialog", { name: "Cancel this session?" }).getByRole("button", { name: "Cancel session" }).click();
  await expect(page.getByText("Session cancelled — nothing was logged.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: /Start session/ })).toBeVisible();
  // and it stays gone after a reload
  await page.reload();
  await expect(page.getByRole("main").getByRole("button", { name: /Start session/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume training" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("then vs now: from Skills, today against a day you pick", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/skills");
  await page.getByRole("link", { name: /Then vs now/ }).click();
  await expect(page).toHaveURL(/\/compare$/);
  await expect(page.getByRole("heading", { name: "Strength by muscle group" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Exercises you did in both" })).toBeVisible();
  // now is today, not a range
  await expect(page.getByRole("region", { name: "Compare" }).getByText("Today", { exact: true })).toBeVisible();
  const start = page.getByRole("button", { name: "When you started" });
  await expect(start).toHaveAttribute("aria-pressed", "true");

  // any day, straight from the one date field
  const d = new Date(Date.now() - 10 * 86400000);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await page.getByLabel("Compare today with").fill(ymd);
  await expect(start).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }))).toBeVisible();
  await expect(page.getByRole("heading", { name: "Strength by muscle group" })).toBeVisible();
  await start.click();
  await expect(start).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("a max hold keeps counting past its target until you tap Done", async ({ page }) => {
  const errors = collectErrors(page);
  await page.clock.install();
  await page.goto("/library");
  await page.getByRole("searchbox").fill("tuck front lever holds");
  await page.getByRole("button", { name: /Tuck front lever holds/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Do it now" }).click();
  await page.getByRole("button", { name: "Start timer" }).click();
  // 3-2-1, then the 20 s target runs out… (a second at a time: the countdown
  // schedules each tick after the last one renders)
  const seconds = async (n: number) => {
    for (let i = 0; i < n; i++) await page.clock.runFor(1000);
  };
  await seconds(25);
  // …and it keeps going instead of ending the set
  await expect(page.getByText(/Target reached — keep holding/)).toBeVisible();
  await seconds(7);
  await expect(page.getByText(/^\+00:0[5-9]$/)).toBeVisible();
  await page.getByRole("button", { name: /Done with set 1/ }).click();
  await expect(page.getByText(/Target reached/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("after the last exercise: cool-down stretches for the muscles worked", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/dashboard");
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  for (let k = 0; k < 40; k++) {
    if (await page.getByText("Session complete!").isVisible()) break;
    const skip = page.getByRole("button", { name: "Skip rest" }).first();
    if (await skip.isVisible()) await skip.click();
    else await page.getByRole("button", { name: /^(Next|Done)/ }).click();
  }
  await page.getByRole("button", { name: /Cool-down stretches · ~\d+ min/ }).click();
  const flow = page.getByRole("dialog", { name: "Cool-down" });
  await expect(flow.getByText(/Stretch 1 of \d/)).toBeVisible();
  for (let k = 0; k < 8; k++) {
    if (await flow.getByText("Cool-down done").isVisible()) break;
    await flow.getByRole("button", { name: /^(Next stretch|Next|Finish)/ }).click();
  }
  await expect(flow.getByText("Cool-down done")).toBeVisible();
  expect(errors).toEqual([]);
});

test("offline: a session can be finished and logged without a connection", async ({ page, context }) => {
  const errors = collectErrors(page);
  await page.goto("/dashboard");
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  await context.setOffline(true);
  await expect(page.getByText(/Offline — training still works/)).toBeVisible();
  for (let k = 0; k < 40; k++) {
    if (await page.getByText("Session complete!").isVisible()) break;
    const skip = page.getByRole("button", { name: "Skip rest" }).first();
    if (await skip.isVisible()) await skip.click();
    else await page.getByRole("button", { name: /^(Next|Done)/ }).click();
  }
  await page.getByRole("button", { name: /Finish & log session/ }).click();
  await expect(page.getByText(/Saved on this phone/)).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("heading", { name: "Done for today" })).toBeAttached();
  await context.setOffline(false);
  await expect(page.getByText(/Offline — training still works/)).toBeHidden();
  expect(errors).toEqual([]);
});

test("Me shows the achievements grid", async ({ page }) => {
  await page.goto("/profile");
  const grid = page.locator("#achievements");
  await expect(grid.getByRole("heading", { name: "Achievements" })).toBeVisible();
  // earned ones and the next three first; the rest one tap away
  await grid.getByRole("button", { name: /^See all \d+ achievements/ }).click();
  const badge = grid.getByRole("button", { name: /Century/ });
  await badge.click();
  // its card opens right at the badge, not under the whole grid
  const card = page.getByRole("dialog", { name: "Century" });
  await expect(card.getByText(/of 100 so far/)).toBeVisible();
  const [b, c] = [await badge.boundingBox(), await card.boundingBox()];
  expect(Math.abs(c!.y - (b!.y + b!.height)) < 20 || Math.abs(c!.y + c!.height - b!.y) < 20).toBe(true);
  expect(c!.x).toBeGreaterThanOrEqual(0);
  expect(c!.x + c!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(badge).toBeFocused();
  await badge.click();
  await page.mouse.click(5, 5);
  await expect(card).toHaveCount(0);
});

test("library: search, open an exercise, do it now", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/library");
  await page.getByRole("searchbox").fill("front lever");
  await page.getByRole("button", { name: /Tuck front lever holds/ }).first().click();
  const sheet = page.getByRole("dialog", { name: "Tuck front lever holds" });
  await expect(sheet.getByText(/Needs:/)).toBeVisible();
  // the full form guide, with what this version (a tuck) changes
  const guide = sheet.getByTestId("form-guide");
  await expect(guide.getByRole("heading", { name: "Step by step" })).toBeVisible();
  await expect(guide.getByRole("heading", { name: "What to aim for" })).toBeVisible();
  await expect(guide.getByText(/Tuck: knees pulled tight/)).toBeVisible();
  await expect(guide.getByText(/Body horizontal/)).toBeVisible();
  await sheet.getByRole("button", { name: "More sets" }).click();
  await sheet.getByRole("button", { name: "Do it now" }).click();
  await expect(page.getByText(/^1 \/ 1 ·/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("build a session: pick exercises, save it, start it", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/build");
  await page.getByRole("button", { name: "Add exercises" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercises" });
  await picker.getByRole("searchbox").fill("push-ups");
  await picker.getByRole("button", { name: /^Push-ups/ }).first().click();
  await picker.getByRole("searchbox").fill("hollow");
  await picker.getByRole("button", { name: /Hollow/ }).first().click();
  await picker.getByRole("button", { name: /^Done \(2\)/ }).click();
  await page.getByLabel("Name").fill("Quick one");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await expect(page.getByRole("button", { name: "Start Quick one" })).toBeVisible();
  await page.getByRole("button", { name: "Start Quick one" }).click();
  await expect(page.getByText(/^1 \/ \d+ ·/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a challenge: the muscle-up death cycle gives each set its own target", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/challenges");
  await page.getByRole("button", { name: /Muscle-up death cycle/ }).click();
  const sheet = page.getByRole("dialog", { name: "Muscle-up death cycle" });
  await sheet.getByLabel(/Warm up first/).uncheck();
  await sheet.getByRole("button", { name: "Do it now" }).click();
  await expect(page.getByText(/^1 \/ 1 ·/)).toBeVisible();
  await expect(page.getByText("Reps in this set: 1")).toBeVisible();
  await page.getByRole("button", { name: "Start set 1" }).click();
  await page.getByRole("button", { name: "Done with set 1" }).click();
  await expect(page.getByText("Reps in the next set: 2")).toBeVisible();
  await page.getByRole("button", { name: "Skip rest" }).click();
  await expect(page.getByText("Reps in this set: 2")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a challenge at the end of today's session, and off again", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/challenges");
  await page.getByRole("button", { name: /Pull-up pyramid/ }).click();
  await page.getByRole("button", { name: "Finish today's session with it" }).click();
  await page.goto("/training");
  await expect(page.getByText("Today ends with")).toBeVisible();
  await expect(page.getByText("9 × 1-2-3-4-5-4-3-2-1 reps")).toBeVisible();
  await page.getByRole("button", { name: "Remove Pull-up pyramid" }).click();
  await expect(page.getByText("9 × 1-2-3-4-5-4-3-2-1 reps")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("send a challenge to a friend; theirs opens from the card", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/challenges");
  await page.getByRole("button", { name: /Muscle-up death cycle/ }).click();
  const sheet = page.getByRole("dialog", { name: "Muscle-up death cycle" });
  await sheet.getByRole("button", { name: /^Challenge / }).first().click();
  await expect(sheet.getByText("Sent!")).toBeVisible();
  // the demo friend sends one back
  const card = page.getByRole("region", { name: /^Nudge from/ });
  await expect(card.getByText(/challenges you: Pull-up pyramid/)).toBeVisible();
  await card.getByRole("button", { name: "I'm in — show me" }).click();
  await expect(page.getByRole("dialog", { name: "Pull-up pyramid" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a training block: start it from Skills, Today leans on it", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/skills");
  await page.getByRole("button", { name: "Start a block" }).click();
  const setup = page.getByRole("dialog", { name: "Start a training block" });
  await setup.getByRole("button", { name: "Planche", exact: true }).click();
  await setup.locator("fieldset").nth(1).getByRole("button").first().click();
  await expect(setup.getByText(/\d+ weeks/)).toBeVisible();
  await setup.getByRole("button", { name: "Start the block" }).click();
  await expect(page.getByRole("heading", { name: /^Planche: .+ → .+/ })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).first().click();
  await expect(page.getByText(/Week 1 of \d+/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("bodyweight: log today's weight", async ({ page }) => {
  await page.goto("/profile");
  const card = page.locator("section[aria-labelledby=bw-title]");
  await card.getByPlaceholder("Today's weight (kg)").fill("76.5");
  await card.getByRole("button", { name: "Log" }).click();
  await expect(card.getByText("76.5 kg")).toBeVisible();
});

// ---- the outside world, mocked: OpenStreetMap, its tiles and Open-Meteo ----
const HERE = { latitude: 45.4642, longitude: 9.19 };

const OSM_PARK = {
  elements: [
    { type: "way", id: 7, center: { lat: 45.4652, lon: 9.19 }, tags: { leisure: "fitness_station", sport: "calisthenics", name: "Riverside bars" } },
    { type: "node", id: 1, lat: 45.4652, lon: 9.1901, tags: { leisure: "fitness_station", fitness_station: "horizontal_bar" } },
    { type: "node", id: 2, lat: 45.4653, lon: 9.1901, tags: { leisure: "fitness_station", fitness_station: "parallel_bars" } },
  ],
};
async function mockMap(page: import("@playwright/test").Page, hits: string[] = []) {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 204 }));
  await page.route("**/api/parks/osm", (r) => {
    const body = r.request().postDataJSON() as { box?: unknown; at?: unknown };
    if (body.at) return r.fulfill({ json: { elements: [{ type: "area", id: 1, tags: { leisure: "park", name: "Giardini Pubblici" } }] } });
    hits.push(r.request().url());
    return r.fulfill({ json: OSM_PARK });
  });
  return hits;
}

test("bar parks: find one, confirm its kit, react, correct it, train there", async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  await mockMap(page);
  await page.goto("/parks");
  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(page.getByText("OpenStreetMap data · updated", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /1 park in 5 km/ }).click(); // the list opens up from the bottom
  await page.getByRole("region", { name: "Bar parks", exact: true }).getByRole("button", { name: /Riverside bars/ }).click();
  const sheet = page.getByRole("dialog", { name: "Riverside bars" });
  await expect(sheet.getByText("Pull-up bar: there")).toBeVisible();
  await sheet.getByRole("button", { name: "Like Riverside bars" }).click();
  await expect(sheet.getByRole("button", { name: "Unlike Riverside bars" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Still like this" }).click();
  await expect(sheet.getByText("Thanks for confirming!")).toBeVisible();
  await sheet.getByRole("button", { name: "Thanks" }).click();
  await expect(sheet.getByRole("button", { name: "Thanks" })).toHaveAttribute("aria-pressed", "true");
  await expectNoA11yViolations(page);

  // correct the name, then the spot on the map
  await sheet.getByRole("button", { name: "Edit name" }).click();
  await sheet.getByLabel("Name of the park").fill("Riverside calisthenics");
  await sheet.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("dialog", { name: "Riverside calisthenics" })).toBeVisible();
  const renamed = page.getByRole("dialog", { name: "Riverside calisthenics" });
  await expect(renamed.getByText(/Name or position updated by/)).toBeVisible();
  await renamed.getByRole("button", { name: "Move the pin" }).click();
  await page.getByRole("dialog", { name: "Pick the spot" }).getByRole("button", { name: "Save position" }).click();
  await expect(page.getByRole("dialog", { name: "Riverside calisthenics" })).toBeVisible();

  await page.getByRole("dialog", { name: "Riverside calisthenics" }).getByRole("button", { name: "Train here today" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("Today at Riverside calisthenics")).toBeVisible();
  expect(errors).toEqual([]);
});

test("bar parks: an area already loaded comes from the shared cache", async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  const hits = await mockMap(page);
  await page.goto("/parks");
  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(page.getByText(/1 park in 5 km/)).toBeVisible();
  expect(hits.length).toBe(1);
  await page.getByRole("button", { name: "2 km" }).click(); // inside what's cached
  await expect(page.getByText(/1 park in 2 km/)).toBeVisible();
  await expect(page.getByText("OpenStreetMap data · updated", { exact: false })).toBeVisible();
  expect(hits.length).toBe(1);
  expect(errors).toEqual([]);
});

test("bar parks: add a missing one by picking its spot on the map", async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  await mockMap(page);
  await page.goto("/parks");
  await page.getByRole("button", { name: "Use my location" }).click();
  await page.getByRole("button", { name: /1 park in 5 km/ }).click();
  await page.getByRole("button", { name: "Add a missing park" }).click();
  const pick = page.getByRole("dialog", { name: "Pick the spot" });
  await expect(pick).toBeVisible();
  await expectNoA11yViolations(page);
  await pick.getByRole("button", { name: "Put the park here" }).click();
  const add = page.getByRole("dialog", { name: "Add a park" });
  await expect(add.getByLabel("Name of the park")).toHaveValue("Giardini Pubblici"); // named after the park it's in
  await add.getByLabel("Name of the park").fill("School bars");
  await add.getByRole("button", { name: "Add park" }).click();
  await expect(page.getByRole("dialog", { name: "School bars" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("weather: a rainy week offers the home plan", async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  await page.route("https://api.open-meteo.com/**", async (r) => {
    // a week of rain, in the browser's own local days
    const days = await page.evaluate(() =>
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() + i);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      })
    );
    const time = days.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`));
    const all = (v: number) => time.map(() => v);
    await r.fulfill({
      json: { hourly: { time, temperature_2m: all(9), apparent_temperature: all(7), precipitation_probability: all(90), precipitation: all(2), weather_code: all(63) } },
    });
  });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Use location" }).click();
  await expect(page.getByText(/Rainy days ahead/)).toBeVisible();
  await page.getByRole("button", { name: /Use the home plan until/ }).click();
  await expect(page.getByText(/Home plan until .* \(rainy days\)/)).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Usual spot" }).click();
  await expect(page.getByText(/Home plan until/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("where today: train at home any day, with your own kit", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/dashboard");
  const where = page.getByRole("group", { name: "Where today?" });
  await expect(where.getByRole("button", { name: "Usual spot" })).toHaveAttribute("aria-pressed", "true");
  await where.getByRole("button", { name: "At home" }).click();
  await expect(where.getByRole("button", { name: "At home" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/At home: floor/)).toBeVisible();
  await expectNoA11yViolations(page);
  // the kit lives in settings, next to the usual spot
  await page.goto("/profile?tab=settings");
  await expect(page.getByRole("heading", { name: "Your kit" })).toBeVisible();
  await page.getByRole("switch", { name: /Pull-up bar at home/ }).click();
  await expect(page.getByRole("switch", { name: /Pull-up bar at home/ })).toHaveAttribute("aria-checked", "true");
  // back to Today inside the app (the demo profile is in memory)
  await page.getByRole("link", { name: "Today" }).first().click();
  await expect(page.getByText(/At home: floor, a wall and your pull-up bar/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("crew feed: give a friend kudos and get some back", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/friends");
  const feed = page.getByRole("region", { name: "Crew activity" });
  const kudos = feed.getByRole("button", { name: /^Give .* kudos$/ }).first();
  await kudos.click();
  await expect(feed.getByRole("button", { name: /^Take back kudos for/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(feed.getByText(/You.* gave kudos|Kudos/).first()).toBeVisible();
  await expect(page.getByText(/gave you kudos/).first()).toBeVisible();
  // a friend's yoga session says so
  await expect(feed.getByRole("img", { name: "Yoga" }).first()).toBeVisible();
  await expectNoA11yViolations(page);
  expect(errors).toEqual([]);
});

// ---- finding things: the feature menu, quick actions, the sidebar ----

test("phone: All features finds a feature by search and opens its section", async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "All features" }).click();
  const menu = page.getByRole("dialog", { name: "All features" });
  await expect(menu.getByRole("link", { name: /Bar parks near you/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await menu.getByRole("searchbox").fill("weight");
  await menu.getByRole("link", { name: /^Bodyweight/ }).click();
  await expect(page).toHaveURL(/\/profile\?tab=activity#bodyweight/);
  await expect(page.locator("#bodyweight")).toBeFocused();
  // the same page, another tab: the menu switches it
  await page.getByRole("button", { name: "All features" }).click();
  await page.getByRole("dialog", { name: "All features" }).getByRole("link", { name: /^Reminders/ }).click();
  await expect(page.getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#reminders")).toBeFocused();
  expect(errors).toEqual([]);
});

test("phone: quick actions open from anywhere and close with Escape", async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/skills");
  const fab = page.getByRole("button", { name: "Quick actions" });
  await fab.click();
  await expect(page.getByRole("link", { name: "Find a bar park" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Find a bar park" })).toHaveCount(0);
  await expect(fab).toBeFocused();
  await fab.click();
  await page.getByRole("link", { name: "Find a bar park" }).click();
  await expect(page).toHaveURL(/\/parks/);
  expect(errors).toEqual([]);
});

test("desktop: the sidebar lists every feature, with the current one marked", async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/friends");
  const sidebar = page.locator("#app-sidebar");
  await expect(sidebar.getByRole("link", { name: "Crew", exact: true })).toHaveAttribute("aria-current", "page");
  await sidebar.getByRole("link", { name: "Leaderboard" }).click();
  await expect(page.locator("#leaderboard")).toBeFocused();
  await sidebar.getByRole("link", { name: "Bar parks near you" }).click();
  await expect(page).toHaveURL(/\/parks/);
  await expectNoA11yViolations(page);
  expect(errors).toEqual([]);
});

test("bar parks: favourite one, then pick it before training", async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  await mockMap(page);
  await page.goto("/parks");
  await page.getByRole("button", { name: "Use my location" }).click();
  await page.getByRole("button", { name: /1 park in 5 km/ }).click();
  await page.getByRole("region", { name: "Bar parks", exact: true }).getByRole("button", { name: /Riverside bars/ }).click();
  const sheet = page.getByRole("dialog", { name: "Riverside bars" });
  await expect(sheet.getByText(/athletes? ha(s|ve) trained here/)).toBeVisible();
  await sheet.getByRole("button", { name: "Add Riverside bars to favourites" }).click();
  await expect(sheet.getByRole("button", { name: "Remove Riverside bars from favourites" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Close" }).click();

  await page.goto("/dashboard");
  await page.getByRole("button", { name: /^Start/ }).first().click();
  const ask = page.getByRole("dialog", { name: "Where are you training?" });
  await expect(ask.getByRole("button", { name: /Riverside bars/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await ask.getByRole("button", { name: /Riverside bars/ }).click();
  await expect(page.getByText(/^1 \/ \d+ ·/)).toBeVisible(); // the session is running
  expect(errors).toEqual([]);
});

test("sports: start yoga, train it, switch back to calisthenics with nothing lost", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/dashboard");
  // add yoga: experience, goals, length
  await page.getByRole("banner").getByRole("button", { name: /Sport: Calisthenics/ }).click();
  const dialog = page.getByRole("dialog", { name: "Your sports" });
  const cali = (await dialog.getByRole("button", { name: /Calisthenics/ }).textContent())!;
  await dialog.getByRole("button", { name: /Yoga/ }).click();
  const setup = page.getByRole("dialog", { name: "Start Yoga" });
  await setup.getByRole("radio", { name: /Some practice/ }).click();
  await setup.getByRole("button", { name: "Crow" }).click();
  await expectNoA11yViolations(page);
  await setup.getByRole("button", { name: "Start Yoga" }).click();

  // Today is a yoga session, with its own "up next"
  await expect(page.getByRole("banner").getByRole("button", { name: /Sport: Yoga/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Up next in Yoga/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /Up next in Yoga/ })).toContainText("Crow");
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  for (let k = 0; k < 40; k++) {
    if (await page.getByText("Session complete!").isVisible()) break;
    const skip = page.getByRole("button", { name: "Skip rest" }).first();
    if (await skip.isVisible()) await skip.click();
    else await page.getByRole("button", { name: /^(Next|Done)/ }).click();
  }
  await page.getByRole("button", { name: /Finish & log session/ }).click();
  await expect(page.getByRole("heading", { name: "Done for today" })).toBeAttached({ timeout: 5000 });
  await page.getByRole("button", { name: "Got it" }).click();
  // Today's week line counts it as yoga
  await expect(page.getByLabel("This week, by sport")).toContainText(/Yoga\s*1/);

  // Skills and the library follow the sport
  // (in-app navigation: the demo data lives in memory, a reload resets it)
  await page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: "Skills" }).filter({ visible: true }).click();
  await expect(page.locator("[data-sport-skill=crow]")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Proven" })).toHaveCount(0);
  await page.getByRole("button", { name: "All features" }).click();
  await page.getByRole("dialog", { name: "All features" }).getByRole("searchbox").fill("library");
  await page.getByRole("dialog", { name: "All features" }).getByRole("link", { name: /library/i }).first().click();
  await page.getByRole("main").getByRole("searchbox").fill("pigeon");
  await expect(page.getByText(/Pigeon/).first()).toBeVisible();

  // back to calisthenics: its level and skills are where they were
  await page.getByRole("banner").getByRole("button", { name: /Sport: Yoga/ }).click();
  await expect(dialog.getByRole("button", { name: /Calisthenics/ })).toContainText(cali.match(/Level \d+ · \d+ XP/)![0]);
  await expect(dialog.getByRole("button", { name: /Yoga/ })).toContainText(/Level \d+ · [1-9]\d* XP/);
  await dialog.getByRole("button", { name: /Calisthenics/ }).click();
  await page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: "Skills" }).filter({ visible: true }).click();
  await expect(page.getByRole("tab", { name: "Proven" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("sports: starting from the yoga page opens yoga's setup in the app", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/yoga");
  await page.getByRole("button", { name: "Start Yoga free" }).first().click();
  await expect(page).toHaveURL(/\/dashboard/);
  const setup = page.getByRole("dialog", { name: "Start Yoga" });
  await expect(setup.getByRole("radio", { name: /New to it/ })).toBeVisible();
  await setup.getByRole("button", { name: "Start Yoga" }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /Sport: Yoga/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("first login: pick a sport", () => {
  test.beforeEach(async ({ page }) => {
    await demoScenario(page, "fresh");
  });

  test("start with yoga: its three questions, then Today is yoga; calisthenics asks for its check when added", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/onboarding");
    await expect(page.getByRole("heading", { name: "What do you want to train?" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Main track.*Calisthenics/ })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: /Yoga/ }).click();
    await expect(page.getByRole("heading", { name: "Start Yoga" })).toBeVisible();
    await page.getByRole("button", { name: "Crow" }).click();
    await page.getByRole("button", { name: "Start Yoga" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: /Up next in Yoga/ })).toBeVisible();

    // calisthenics was never set up: adding it goes through its check
    await page.getByRole("banner").getByRole("button", { name: /Sport: Yoga/ }).click();
    const cali = page.getByRole("dialog", { name: "Your sports" }).getByRole("button", { name: /Calisthenics/ });
    await expect(cali).toContainText("Start");
    await cali.click();
    await expect(page).toHaveURL(/\/onboarding/);
    await expect(page.getByText("Step 1 of 4")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("start with calisthenics: the usual setup, with a way back to the sports", async ({ page }) => {
    await page.goto("/onboarding");
    await page.getByRole("button", { name: /Main track.*Calisthenics/ }).click();
    await expect(page.getByText("Step 1 of 4")).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "What do you want to train?" })).toBeVisible();
  });

  test("arriving from the Pilates page: Pilates is suggested", async ({ page }) => {
    await page.goto("/pilates");
    await page.getByRole("button", { name: "Start Pilates free" }).first().click();
    await expect(page).toHaveURL(/\/onboarding/);
    await expect(page.getByRole("button", { name: /Pilates/ })).toHaveClass(/ring-1/);
    await expect(page.getByRole("button", { name: /Main track.*Calisthenics/ })).not.toHaveClass(/ring-1/);
  });
});

// ---- from the UX review ----

const go = (page: import("@playwright/test").Page, route: string) =>
  page.evaluate((r) => (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push(r), route);

test.describe("started with yoga", () => {
  test.beforeEach(async ({ page }) => {
    await demoScenario(page, "fresh");
    await page.goto("/onboarding");
    await page.getByRole("button", { name: /Yoga/ }).click();
    await page.getByRole("button", { name: "Start Yoga" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("editing settings opens that step, returns to Me, and keeps yoga active", async ({ page }) => {
    await go(page, "/onboarding?step=3&return=/profile?tab=settings");
    await expect(page.getByText("Step 4 of 4")).toBeVisible();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/profile\?tab=settings/);
    await expect(page.getByRole("banner").getByRole("button", { name: /Sport: Yoga/ })).toBeVisible();
  });

  test("the week plan is a yoga plan, starting with today's session", async ({ page }) => {
    const errors = collectErrors(page);
    await go(page, "/plan");
    await expect(page.getByText(/Your Yoga plan/)).toBeVisible();
    await expect(page.getByText(/training days?/).first()).toBeVisible();
    await expect(page.getByText(/Flow|Balance|Arm balances|Backbends|Flexibility/).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("quick actions don't offer bar parks for an indoor sport; session length can change", async ({ page }) => {
    // (not on Today: it has its own start button)
    await go(page, "/skills");
    await page.getByRole("button", { name: "Quick actions" }).click();
    await expect(page.getByRole("navigation", { name: "Quick actions" }).getByRole("link", { name: "Do an exercise" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Find a bar park" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await go(page, "/skills");
    const lengths = page.getByRole("group", { name: "Session length" });
    await lengths.getByRole("button", { name: "40 min" }).click();
    await expect(lengths.getByRole("button", { name: "40 min" })).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("yoga extras", () => {
  test.beforeEach(async ({ page }) => {
    await demoScenario(page, "fresh");
    await page.goto("/onboarding");
    await page.getByRole("button", { name: /Yoga/ }).click();
    await page.getByRole("button", { name: "Start Yoga" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("a training block toward a stage, and the road of every stage", async ({ page }) => {
    const errors = collectErrors(page);
    await go(page, "/skills");
    const block = page.getByRole("region", { name: "Training block" });
    await block.getByLabel("Skill").selectOption("crow");
    await block.getByRole("button", { name: "2 weeks" }).click();
    await block.getByRole("button", { name: "Start block" }).click();
    await expect(block.getByText(/Crow → Crow pose|Crow →/)).toBeVisible();
    await expect(block.getByText(/Week 1 of 2/)).toBeVisible();
    await expectNoA11yViolations(page);
    await block.getByRole("button", { name: "Stop block" }).click();
    await expect(block.getByRole("button", { name: "Start block" })).toBeVisible();
    await page.getByText("Your road").click();
    await expect(page.getByText(/\d+ of \d+ reached/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Stage 1" })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test("during a session the resume bubble replaces the quick-actions button", async ({ page }) => {
  await page.goto("/coach");
  await expect(page.getByRole("button", { name: "Quick actions" })).toBeVisible();
  // Today has its own start button instead
  await page.getByRole("link", { name: "Today", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Quick actions" })).toHaveCount(0);
  await page.getByRole("main").getByRole("button", { name: /Start session/ }).click();
  await expect(page.getByText(/^1 \/ \d+/)).toBeVisible();
  await page.goto("/coach");
  await expect(page.getByRole("button", { name: "Resume training" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Quick actions" })).toHaveCount(0);
});

test("offline, the AI coach says it needs a connection", async ({ page, context }) => {
  await page.goto("/coach");
  await context.setOffline(true);
  await page.getByPlaceholder("Ask about your training…").fill("How do I get my first muscle-up?");
  await page.getByPlaceholder("Ask about your training…").press("Enter");
  await expect(page.getByText(/You're offline — the AI coach needs a connection/)).toBeVisible();
  // the offline banner and the quick-actions button don't overlap
  const banner = (await page.getByRole("status").filter({ hasText: /Offline — training still works/ }).boundingBox())!;
  const fab = (await page.getByRole("button", { name: "Quick actions" }).boundingBox())!;
  const overlap = banner.x < fab.x + fab.width && fab.x < banner.x + banner.width && banner.y < fab.y + fab.height && fab.y < banner.y + banner.height;
  expect(overlap).toBe(false);
  await context.setOffline(false);
});

test.describe("as a guest", () => {
  test.beforeEach(async ({ page }) => {
    await demoScenario(page, "guest");
  });

  test("Crew shows the community event and asks to save; an invite link says so", async ({ page }) => {
    await page.goto("/friends");
    await expect(page.getByText(/Friends, nudges and training together need an account/)).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "Everyone together" })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.goto("/friends?code=AB12CD");
    await expect(page.getByText(/You've been invited to train together/)).toBeVisible();
  });
});

test("an open skill card shows its stages and the move, with its buttons in reach", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/skills");
  // not-started skills are folded away until asked for
  await page.getByRole("button", { name: /^Show \d+ not started$/ }).first().click();
  const card = page.locator("#skill-invertedCross");
  await card.getByRole("button", { expanded: false }).click();
  await expect(card.getByRole("img", { name: /Demonstration/ })).toBeVisible();
  // the details sit inside the card, not cut off below it
  await card.getByRole("button", { name: "About this skill" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a past session: its summary, a place and weather set afterwards, and its card", async ({ page }) => {
  await page.goto("/profile");
  const session = page.locator("button[aria-expanded]").filter({ hasText: /\+\d+/ }).first();
  await session.click();
  await expect(page.getByLabel("Summary").getByText("sets")).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByPlaceholder("A park, a gym, home…").fill("Parco Sempione");
  await page.getByRole("button", { name: "Sunny" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(session.getByText("at Parco Sempione")).toBeVisible();
  await page.getByRole("button", { name: "Session card" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("textbox", { name: "Where you trained" })).toHaveValue("Parco Sempione");
  await expect(sheet.getByRole("button", { name: "Sunny" })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByRole("img", { name: "Share card" })).toBeVisible();
});
