# BarQuests — developer notes

> Detailed implementation notes, written as the app grew. They explain the
> reasoning behind individual features (data shapes, edge cases, design
> trade-offs). Some sections describe earlier iterations — for example the
> original placement quiz or the standalone Skills, Trophy road and Pomodoro
> pages, which have since been replaced or merged into Progress. When the
> notes and the code disagree, the code is authoritative. For an overview
> and setup instructions, see the [README](../README.md).


A gamified, mobile-first calisthenics training app: a per-area placement
assessment (pulling, pushing, balance, core, legs, levers, mobility) asks for
rep baselines, the hardest variation of each main skill plus how solid it is,
and quick not-yet / working / can-do chips for side skills filtered to your
level in that area — so strong pullers who are new to pushing get placed
correctly in both. Sessions then learn from you: every exercise you complete,
skip or mark too hard feeds per-exercise memory (ease to an easier rung, add a
set, step up a rung, remember your usual rep tweaks) and per-skill mastery,
with a "Coach update" suggesting stage changes when you're ready (or
struggling). The exercise timer also feeds it: rest actually taken and hold
times are learned (after filtering out backgrounded app time, interruptions,
tapped-through sets and forgotten timers, then taking medians per session and
across sessions), so rest periods and hold targets match the athlete. What the
athlete *claims* ("10 push-ups", "5s full front lever") is tracked as a claim
until a Skill Check in a regular session proves it: hit the target and it's
verified (or raised); miss on two separate days and the baseline is set to
what was measured or a step back is suggested. Regular training counts too:
a logged set of pull-ups or a clean hold of the claimed stage verifies a claim
(but a tired mid-session set never counts against one). Reps can be logged
per set from the timer, rest between exercises in guided mode is learned as
well, a "Coach insights" card shows what's been learned, and the plan page,
paired sessions and AI coach all use the same history. Then complete sessions
(warm-up → main focus → accessory → finisher) tailored to your body stats,
skill stage — across 50 tracked skills, from Front Lever to Iron Cross, Victorian Cross, and
Manna, each with its own description in a full skills catalog — and the
equipment you actually have at your park, including bands and weights —
with a per-exercise timer, AI-powered technique tips, a casino-style bonus
wheel with randomized modifiers (and a nudge toward an easier skill if you
pick one that's a stretch for your level), a Clash Royale-style trophy road
mapping every skill across your level with its own calisthenics-flavored
chapter titles — unified with a single XP/level number via a 1-5 mastery
rating per skill, so a skill you've truly mastered raises your level
immediately while one you've merely attempted stays honest without being
blocked outright — live easier/harder adjustments (buttons, a press-and-drag
swipe gesture, or whole-session feedback that composes with both) with a
"swap for something easier" option on any exercise, a full-screen guided
training mode that steps through a
session hands-free, a unified top-center toast system for every
info/success/warning/error message, celebration animations, streaks that freeze
through rest days instead of breaking, weekly missions, skill/XP charts, a
redesigned dashboard, a training history with per-set results and personal records, sessions fitted to your chosen length, day/week/month plan
generation with optional AI coach notes, a friends list with mutual add and
nudges, daily training reminders with rotating fun
punch-lines, and paired training via a share
code. The profile is organised into Progress / Skills / Settings / Account
tabs; Account has a data export and a danger zone (reset training memory,
reset verifications, reset skills, start over, delete account), each showing
exactly what it removes and keeps, with typed confirmation for the
irreversible ones. Installable as a PWA.

## Stack

- Next.js 14 (App Router) + TypeScript
- Tailwind CSS
- Firebase Auth (Google sign-in) + Firestore
- No chart library — the radar and XP charts are custom SVG

## 1. Install

```bash
npm install
```

## 2. Create a Firebase project

1. Go to https://console.firebase.google.com and create a project.
2. **Authentication** → Sign-in method → enable **Google**, and also enable
   **Anonymous** — that's what powers "Try it first — no account needed"
   (guests get an anonymous account; "Save with Google" links Google to it,
   keeping everything). Without it, the guest button shows an explanatory
   error and Google sign-in still works.
3. **Firestore Database** → create a database (start in production mode).
4. Project settings → General → "Your apps" → add a **Web app** → copy the config values.

Create `.env.local` from the example and fill in the values:

```bash
cp .env.local.example .env.local
```

```
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
```

## 3. Firestore security rules

In the Firebase console → Firestore → Rules, use:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;

      match /friends/{friendUid} {
        allow read: if request.auth != null && request.auth.uid == uid;
        // both sides of a mutual add need to write: the person adding writes
        // their own list (auth.uid == uid) AND mirrors the entry into the
        // other person's list (auth.uid == friendUid, the doc's own id).
        allow write: if request.auth != null &&
          (request.auth.uid == uid || request.auth.uid == friendUid);
      }

      // finished-session history, private to its owner
      match /sessions/{sessionId} {
        allow read, write: if request.auth != null && request.auth.uid == uid;
      }

      match /pings/{pingId} {
        allow read, delete: if request.auth != null && request.auth.uid == uid;
        // only an established friend can drop a nudge in your inbox
        allow create: if request.auth != null && request.auth.uid != uid &&
          request.resource.data.fromUid == request.auth.uid &&
          request.resource.data.message is string &&
          request.resource.data.message.size() <= 200 &&
          exists(/databases/$(database)/documents/users/$(uid)/friends/$(request.auth.uid));
      }

      // the crew feed: your finished sessions, for your friends to see;
      // a friend may only add or take back their own kudos
      match /feed/{itemId} {
        allow read: if request.auth != null && (request.auth.uid == uid ||
          exists(/databases/$(database)/documents/users/$(uid)/friends/$(request.auth.uid)));
        // the owner writes it (and rewrites it without their name when the
        // account is deleted — see anonymize.ts)
        allow create, update: if request.auth != null && request.auth.uid == uid
          && request.resource.data.uid == uid
          && request.resource.data.keys().hasOnly(['uid', 'name', 'focusLabel', 'sport', 'minutes', 'xp', 'exercises', 'records', 'streak', 'paired', 'createdAtISO', 'kudos'])
          && (!('sport' in request.resource.data) || request.resource.data.sport in ['yoga', 'pilates'])
          && request.resource.data.name is string && request.resource.data.name.size() <= 40
          && request.resource.data.records is list && request.resource.data.records.size() <= 3;
        allow update: if request.auth != null && request.auth.uid != uid
          && exists(/databases/$(database)/documents/users/$(uid)/friends/$(request.auth.uid))
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['kudos'])
          && request.resource.data.get('kudos', {}).diff(resource.data.get('kudos', {})).affectedKeys().hasOnly([request.auth.uid]);
        allow delete: if request.auth != null && request.auth.uid == uid;
      }
    }

    // minimal public info so friends can be found by code — see PublicProfile.
    // "get" only: a profile can be opened by its id, but the collection can't
    // be listed, so nobody can download every player's profile.
    match /profiles/{uid} {
      allow get: if request.auth != null;
      allow write: if request.auth != null && request.auth.uid == uid;
    }

    // friend-code -> uid reverse lookup, one doc per user, immutable once set.
    // "get" only, or listing it would reveal every uid.
    match /usercodes/{code} {
      allow get: if request.auth != null;
      allow create: if request.auth != null && request.resource.data.uid == request.auth.uid;
      // released when its owner deletes their account
      allow delete: if request.auth != null && resource.data.uid == request.auth.uid;
    }

    match /pairings/{code} {
      // opened by code; listed only for your own (account deletion finds them)
      allow get: if request.auth != null;
      allow list: if request.auth != null && resource.data.hostUid == request.auth.uid;
      allow create: if request.auth != null && request.resource.data.hostUid == request.auth.uid;
      allow update: if request.auth != null &&
        (resource.data.hostUid == request.auth.uid ||
         request.resource.data.guestUid == request.auth.uid);
      // pairings hold the host's body stats and skills — removed on account deletion
      allow delete: if request.auth != null && resource.data.hostUid == request.auth.uid;
    }

    // opt-in global weekly leaderboard: a short name, level and the week's
    // totals only. Anyone signed in can read it; only the owner writes their
    // own entry, guests can't, and numbers must be ones a real week allows
    // (the same limits as BOARD_LIMITS in src/lib/leaderboard.ts).
    match /leaderboard/{week}/entries/{uid} {
      function count(v, max) { return v is int && v >= 0 && v <= max; }
      allow read: if request.auth != null;
      allow create, update: if request.auth != null && request.auth.uid == uid
        && request.auth.token.firebase.sign_in_provider != 'anonymous'
        && week.matches('^[0-9]{4}-W[0-9]{2}$')
        && request.resource.data.keys().hasOnly(['name', 'level', 'sessions', 'minutes', 'verified', 'xp'])
        && request.resource.data.name is string && request.resource.data.name.size() <= 40
        && request.resource.data.level is int && request.resource.data.level >= 1 && request.resource.data.level <= 1000
        && count(request.resource.data.sessions, 21)
        && count(request.resource.data.minutes, 1800)
        && count(request.resource.data.verified, 30)
        && count(request.resource.data.xp, 20000);
      allow delete: if request.auth != null && request.auth.uid == uid;
    }

    // monthly community events: one number per player, which the app sums
    // with an aggregation query (that needs read access to the collection)
    match /events/{month}/players/{uid} {
      allow read: if request.auth != null;
      allow create, update: if request.auth != null && request.auth.uid == uid
        && month.matches('^[0-9]{4}-[0-9]{2}$')
        && request.resource.data.keys().hasOnly(['value', 'updatedAtISO'])
        && request.resource.data.value is int
        && request.resource.data.value >= 0 && request.resource.data.value <= 100000;
      allow delete: if request.auth != null && request.auth.uid == uid;
    }

    // bar parks: parks athletes added (OpenStreetMap ones have no doc) and
    // each athlete's one report per park. Others may only change their own
    // reaction on a report.
    match /parks/{parkId} {
      function validSpot(d) {
        return d.name is string && d.name.size() <= 60
          && d.lat is number && d.lat >= -90 && d.lat <= 90
          && d.lon is number && d.lon >= -180 && d.lon <= 180
          && d.cell is string && d.cell.size() <= 16;
      }
      allow read: if request.auth != null;
      // an athlete's own park, or the first community edit of an
      // OpenStreetMap park (its doc id is the map's id, "osm-…")
      allow create: if request.auth != null
        && request.resource.data.keys().hasOnly(['name', 'lat', 'lon', 'cell', 'source', 'createdBy', 'createdAtISO', 'editedBy', 'editedByName', 'editedAtISO'])
        && request.resource.data.createdBy == request.auth.uid
        && validSpot(request.resource.data)
        && ((request.resource.data.source == 'user' && request.resource.data.name.size() > 0)
          || (request.resource.data.source == 'osm' && parkId.matches('^osm-[nwr][0-9]+$')));
      // anyone may correct a park's name or position, as themselves
      allow update: if request.auth != null
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['name', 'lat', 'lon', 'cell', 'editedBy', 'editedByName', 'editedAtISO'])
        && request.resource.data.editedBy == request.auth.uid
        && request.resource.data.editedByName is string && request.resource.data.editedByName.size() <= 40
        && validSpot(request.resource.data);
      allow delete: if request.auth != null && resource.data.createdBy == request.auth.uid;

      // likes: one per athlete (the count is in parkStats)
      match /likes/{uid} {
        allow read: if request.auth != null;
        allow create: if request.auth != null && request.auth.uid == uid
          && request.resource.data.keys().hasOnly(['atISO']) && request.resource.data.atISO is string;
        allow delete: if request.auth != null && request.auth.uid == uid;
      }

      // sessions logged here: one doc per athlete, its count only goes up by one
      match /trained/{uid} {
        allow read: if request.auth != null;
        allow create: if request.auth != null && request.auth.uid == uid
          && request.resource.data.keys().hasOnly(['sessions', 'firstISO', 'lastISO'])
          && request.resource.data.sessions == 1;
        allow update: if request.auth != null && request.auth.uid == uid
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['sessions', 'lastISO'])
          && request.resource.data.sessions == resource.data.sessions + 1;
      }

      match /reports/{uid} {
        allow read: if request.auth != null;
        allow create, update: if request.auth != null && request.auth.uid == uid
          && request.resource.data.uid == uid
          && request.resource.data.keys().hasOnly(['uid', 'name', 'kit', 'note', 'atISO', 'reactions'])
          && request.resource.data.kit is map && request.resource.data.kit.size() <= 6
          && request.resource.data.name is string && request.resource.data.name.size() <= 40
          && (!('note' in request.resource.data) || (request.resource.data.note is string && request.resource.data.note.size() <= 140));
        allow update: if request.auth != null && request.auth.uid != uid
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['reactions'])
          && request.resource.data.get('reactions', {}).diff(resource.data.get('reactions', {})).affectedKeys().hasOnly([request.auth.uid])
          && request.resource.data.get('reactions', {}).get(request.auth.uid, 'thanks') in ['thanks', 'strong', 'fire'];
        allow delete: if request.auth != null && request.auth.uid == uid;
      }
    }
    // public counts per park: likes and athletes who trained there. Each
    // change is ±1 and must come in the same batch as the like (or the first
    // visit) it counts — so nobody can inflate them.
    match /parkStats/{parkId} {
      function base() { return resource == null ? {} : resource.data; }
      function stepped(field, by) {
        return request.resource.data.get(field, 0) == base().get(field, 0) + by;
      }
      function likeDoc() { return /databases/$(database)/documents/parks/$(parkId)/likes/$(request.auth.uid); }
      function visitDoc() { return /databases/$(database)/documents/parks/$(parkId)/trained/$(request.auth.uid); }
      allow read: if request.auth != null;
      allow create, update: if request.auth != null
        && request.resource.data.keys().hasOnly(['likes', 'people'])
        && (
          (request.resource.data.diff(base()).affectedKeys().hasOnly(['likes'])
            && ((stepped('likes', 1) && !exists(likeDoc()) && existsAfter(likeDoc()))
              || (stepped('likes', -1) && exists(likeDoc()) && !existsAfter(likeDoc()))))
          || (request.resource.data.diff(base()).affectedKeys().hasOnly(['people'])
            && stepped('people', 1) && !exists(visitDoc()) && existsAfter(visitDoc()))
        );
    }

    // OpenStreetMap parks, cached per 0.1° cell by whoever loads an area
    // first, so everyone else skips the slow Overpass query. A cell can be
    // refreshed at most once a day, and the date is the server's.
    match /osmCache/{cell} {
      allow read: if request.auth != null;
      allow create, update: if request.auth != null
        && cell.matches('^-?[0-9]{1,4}:-?[0-9]{1,4}$')
        && request.resource.data.keys().hasOnly(['cell', 'parks', 'fetchedAt'])
        && request.resource.data.cell == cell
        && request.resource.data.parks is list && request.resource.data.parks.size() <= 400
        && request.resource.data.fetchedAt == request.time
        && (resource == null || resource.data.fetchedAt < request.time - duration.value(1, 'd'));
    }

    // account deletion (which anonymises your reports) finds them on every park (collection group);
    // it needs a single-field index exemption on reports.uid (collection group)
    match /{path=**}/reports/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid;
    }

    // the server's rate-limit counters (lib/server/rateLimit.ts): written
    // with the service account only, never readable or writable by clients
    match /rateLimits/{counter} {
      allow read, write: if false;
    }
  }
}
```

## 4. Tests

```bash
npm test
```

Runs the unit tests in `tests/` (assessment, adaptation, timing filters,
verification and translations) with Node's built-in test runner — no extra
dependencies.

## 5. Run

```bash
npm run dev
```

Open http://localhost:3000, sign in with Google, and step through the
onboarding wizard. On a phone, or after `npm run build && npm start` in a
real (non-dev) environment, you can install it as an app from the browser's
"Add to Home Screen" / install prompt — it ships a manifest and service worker.

## How it works

- **Landing page** (`/`, signed-out visitors only) — no longer just a
  sign-in button. A **live bonus wheel demo** (`LandingWheelDemo.tsx`) lets
  anyone spin for a real exercise across 12 curated skills — same pool
  logic as the real wheel, same exercise timer, same AI tip button —
  entirely without an account (it spins against `DEFAULT_SKILLS`/
  `DEFAULT_EQUIPMENT` at a beginner-appropriate difficulty, and doesn't
  award XP since there's no account to award it to). Below that, a
  **progress preview** (`LandingProgressPreview.tsx`) shows what tracking
  actually looks like — a level/streak card, the skill radar chart, and a
  trophy-road snippet — using clearly-labeled fabricated example data, not
  live or real in any way. A feature grid and a second sign-in CTA close
  out the page. Signed-in visitors still get redirected straight past all
  of this to `/dashboard` or `/onboarding` as before.
- **Onboarding** (`/onboarding`) is a 4-step mobile wizard:
  1. **About you** — age/height/weight via scroll-snap pickers (a wheel for
     age and weight, a tick-marked ruler for height), sex, which specific
     days of the week you train (a Sun–Sat toggle row, not just a count),
     and typical session length.
  2. **Where you train** — pull-up bar, parallel bars/dip station, rings,
     wall space, vertical pole/tree, monkey bars, resistance/elastic bands,
     and whether you have any weight (a dip belt, weighted vest, plates, or
     a loaded backpack) — exercises that would otherwise call for weight or
     bands automatically swap to what you actually have.
  3. **Your level** — an adaptive placement quiz rather than manually
     setting all 50 skills: it starts with one easy and one hard yes/no
     question to bracket your whole range immediately, then keeps asking
     whatever question narrows that bracket fastest, real questions with a
     real checkable bar ("can you hold a tuck front lever for 5+
     seconds?") — stopping the moment it's confident, not after a fixed
     count, so it's often just 2-6 questions. See "The placement quiz"
     below for the full design — including the always-available manual
     escape hatch for people who'd rather set every skill by hand, which is
     exactly the old flow this replaced. Also collects max pull-ups/dips
     and archer pull-up.
  4. **Your goals** — pick up to 4 skills you most want to progress; those
     focuses show up more often in your training rotation.
- **Training** (`/training`) generates a *complete* session for a rotating
  daily focus across 10 tracks — Front Lever, Back Lever, Planche, Muscle-Up,
  Handstand, Human Flag, Pull Strength, Push Strength, Legs, Core — pulled
  from progression tables keyed to your exact stage. Every session has four
  parts: a **Warm-Up** (targeted mobility for whatever's actually being
  trained that day, not a generic pool — see "Focus-targeted warm-ups"
  below), the **Main Focus** (the day's skill work — the tables are already
  ordered from foundational/propedeutic drills up through the harder work for that
  stage), an **Accessory** block (a complementary strength track), and
  **Final Hits** (a short conditioning finisher). Only focuses your
  equipment can actually support show up (front lever/back lever/muscle-up/
  pull strength need a bar; human flag needs a pole; push strength swaps
  dips for push-ups without bars; handstand swaps wall drills for
  freestanding/crow work without a wall). Legs and Core always work with
  nothing but ground space. Goal tracks are marked with a ★ and appear
  roughly twice as often. Each exercise has a **Start** button that opens an
  inline timer already configured for that exercise's sets, reps, and rest
  (see below), and **−/+** buttons to make it easier or harder on the fly.
  Completing a session awards XP, updates your streak, logs an XP history
  point, progresses weekly missions, and shows a celebration animation for
  level-ups and streak milestones.
- **Dashboard** (`/dashboard`) — a hero "today's session" card as the
  primary call to action, a stat row (streak, skills started out of 50,
  total sessions — each tapping through to where it's explained further),
  the XP bar, this week's missions, and a 6-tile quick-action grid (bonus
  wheel, plan ahead, pair up, skills catalog, focus timer, trophy road).
- **Profile** (`/profile`) — your detailed stats: an SVG skill radar chart
  across the 8 foundational skills, a full scrollable list of all 50
  skills and your stage in each, an XP-over-time line chart, your goal
  chips, body stats, and your equipment list.
- **Trophy road** (`/path`) — a Clash Royale-style level path mapping
  every one of the 50 skills across levels 1–66; see its own section below.
- **Plan** (`/plan`) — generates a schedule instead of just today's
  session: pick Today / This week / This month and it lays out each day's
  focus (or rest day) using the same deterministic, equipment- and
  goal-aware logic as the daily generator, using the exact weekdays you
  picked in onboarding (e.g. "Mon/Wed/Fri") rather than just a count. Tap
  any day to preview its exercises; today's day links straight into
  `/training` to actually log it. An optional "Add AI coach notes" toggle
  calls a small OpenRouter model to write a short intro and one line of
  encouragement per day — see below.
- **Friends** (`/friends`, formerly `/pair` — old links redirect) — the
  friends list plus pair training: one person creates a 6-character code from their
  profile and the equipment at their spot, the other enters it from their own
  account. Once linked, the app generates a shared-focus session where each
  person gets exercises matched to their own stage, gated by the shared
  location's equipment, with synced set/rest structure.
- **Progress** (`/progress`) — Overview (XP chart, verified skills, coach
  insights, radar, skill wall), Skills (all 50 by category, update skills,
  goals), Road (the trophy road) and History (calendar, month totals, every
  finished session with its sets and outcomes, personal bests). `/skills`
  and `/path` redirect here.
- **AI coach chat** (Coach → "Ask your coach") — questions
  about your own training, answered by the OpenRouter model configured for
  the other AI features (`/api/coach-chat`). The app sends training data
  only (skills, what's verified or struggling, equipment, recent sessions —
  `src/lib/coachContext.ts`), never name, email or body stats; the route
  caps message sizes and doesn't log message contents. The conversation is
  kept in the browser tab only.
- **Friends leaderboard & weekly challenge** (Friends tab) — this week's
  sessions, minutes, skills proven and XP among you and your friends, plus a
  challenge that rotates weekly. Each athlete's weekly totals are mirrored
  to their public profile when they log a session; totals are self-reported
  by each client, so this is for friendly competition, not anti-cheat.
- **Video proof** — a Skill Check attempt can be recorded with the camera;
  clips are stored on the device only (IndexedDB, never uploaded), a passed
  check recorded on video is marked "on video", and the clip can be shared
  alongside the card. Resets and account deletion clear the clips.
- **Lock-screen controls** (opt-in, guided mode) — the current exercise,
  rest and next/previous/pause on the lock screen via the Media Session API.
  Phones only show these while audio plays, so a silent loop runs while
  it's on — which can pause music from other apps on some phones.
- **Workout export** — any History session with a duration can be exported
  as a `.tcx` file for platforms that import workout files (e.g. Strava,
  Garmin Connect). Writing to Apple Health or Android Health Connect isn't
  possible from a web app; that would need a native wrapper.
- **Share cards** — after every logged session the Coach update offers
  "Share your session"; new personal records and verified skills each have
  a share button too, as do sessions in History (Me → Activity) and
  verified rows in Skills → Proven. Cards come as a 1080×1920 story or 1080×1080 square, built as
  SVG (`src/lib/shareCards.ts`, with the stick figure in the exercise's key
  position) and rasterized to PNG in the browser; phones get the system
  share sheet, desktops a download. The athlete's name is opt-in — by
  default a card carries only training numbers.
- **Today** (`/dashboard`) — today's session is the hero: focus, time, XP,
  the exercises, and Start opening guided mode in one tap. Under it: a
  seven-day strip (done / planned / today, `src/lib/weekStrip.ts`), one next
  goal (today's Skill Check, else the top "Up next" unlock) and missions.
  After training it turns into "Done for today" with the bonus wheel. Today
  and the full session page share `src/hooks/useTodaysSession.ts`, so both
  always show the same session; a changed focus is remembered for the day.
  Your level and verified skills lead the Skills tab; the header shows the
  same two numbers everywhere.
- **Try before signing in** — guests train with an anonymous Firebase
  account (no friend code or public profile is created for them); "Save
  with Google" links Google to the same account, so nothing is copied. If
  that Google account already has progress, the guest is asked before
  switching (guest progress can't be merged). Friends and pairing ask
  guests to save first.
- **Voice coaching** — guided mode speaks the exercise and its sets/reps,
  set numbers ("Last set"), a ten-second warning on longer holds, rest,
  "Up next" between exercises, "Get ready" and the finish, in English or
  Italian, via the browser's speech synthesis (`src/lib/voice.ts`). A
  speaker toggle in the guided-mode header remembers your choice on the
  device; speech failures never interrupt the session.
- **Exercise demonstrations** — 124 of the 129 exercises that appear in
  sessions (98% of appearances) have a looping stick-figure animation in
  their info sheet and in guided mode, plus a "Common mistakes" list
  (`src/lib/demos/`). A small rig with two-bone inverse kinematics keeps
  hands on the bar and feet on the floor; ~28 movement templates (lever and
  planche stages, dips, push-ups, handstands, squats…) are matched to
  exercise names. Rotations (lever raises, skin the cat) sweep around the
  shoulders in 30° steps. Tests check that every anchored limb reaches its
  anchor through the whole loop and that the figure stays in frame;
  reduced-motion users get the key position as a still.
- **Skill tree** (Skills) — "Up next" pins the three next stages you're
  closest to (mastery on the current stage, plus a bonus when verified and a
  penalty when its Skill Check was missed; then trophy-road distance; goals
  break ties); each area lists started skills as a chain of
  stages (done / current / next / locked) that opens into the full ladder
  with each stage's approximate level, and folds untouched skills away.
  Skills → Road leads with the next three milestones; the full road is
  one tap away. Skills → Proven holds verified skills, the skill wall and
  the radar.
- **Contrast** — muted text uses a `muted` color (#909099, ≥4.7:1 on every
  background) instead of zinc-500/600 (which measured 3.7:1 and 2.3:1 on
  panels), and nothing is smaller than 12px; `tests/contrast.test.ts`
  guards both.
- **Session length** — sessions are fitted to the length chosen in
  onboarding (`src/lib/sessionFit.ts`): bonus work, finisher and accessory
  work are trimmed first, main-skill sets are added when there's room; the
  Skill Check is never cut. Applies to today's session, the plan and
  paired sessions (paired: the shorter of both partners' preferences).
- **History** — every finished session is stored at
  `users/{uid}/sessions/{id}` (see the rules below) with each exercise's
  outcome, prescribed detail and clean per-set results from the timer.
  Exercises show "Last time: 12·11·10 reps", and beating a previous best
  shows up as a new personal record in the Coach update.
- **Bottom tab bar** is the primary navigation on phones, organised by
  feature: Today (the session, the full session page and the week plan) /
  Skills (tree, proven skills, road) / Coach (AI chat, coach insights, AI
  review, week planning, bonus wheel) / Crew (friends, leaderboard, training
  together) / Me (activity — XP chart and history — settings, account). A
  slim top bar with a secondary nav row appears on wider screens; each tab
  stays highlighted on its sub-pages. `/progress` (and its old `?tab=`
  links), `/path`, `/pair` and `/pomodoro` redirect to the new homes.
  Sign-out lives in Me → Account.
- **PWA**: `public/manifest.json` + `public/sw.js` (network-first with
  app-shell caching) + generated icons in `public/icons/`. Registered from
  `src/components/PWARegister.tsx`. `display: "standalone"` plus a
  `display_override` fallback list keep the installed app's browser address
  bar hidden across engines; `appleWebApp.statusBarStyle:
  "black-translucent"` gives the same effect on iOS but draws page content
  underneath the status bar, so `env(safe-area-inset-top)` padding is
  applied globally at the `body` level in `globals.css` (a no-op in a
  normal browser tab, non-zero once installed) to keep content clear of the
  notch/status bar on every page, not just ones using the shared `Nav`.
  **If you change manifest/meta PWA settings, existing installs won't pick
  them up automatically** — uninstall and reinstall the PWA (remove it from
  the home screen, revisit the site, install again) to see changes; this is
  a platform limitation, not a bug in the app.

## The 50 skills, and how they fit together

There are two layers, kept deliberately separate:

- **10 macro tracks** (`SkillTrack` in `src/lib/types.ts`) — Front Lever,
  Back Lever, Planche, Muscle-Up, Handstand, Human Flag, Pull Strength, Push
  Strength, Legs, Core. These drive the daily session rotation and goals —
  keeping the rotation at 10 (rather than 50) means each focus still comes
  around every few days instead of once every seven weeks.
- **50 individually-progressed skills** (`StagedSkillKey`) — the 8 skills
  behind those macro tracks (Front Lever, Back Lever, Planche, Muscle-Up,
  Handstand, Human Flag, Pistol Squat, L-Sit), plus 42 more that aren't part
  of the daily rotation but are fully tracked, staged, and trainable. 12 of
  those are the original "rarer/advanced" set (Iron Cross, Maltese, One-Arm
  Pull-Up, One-Arm Handstand, Dragon Flag, Elbow Lever, One-Arm Push-Up,
  Nordic Curl, Shrimp Squat, Handstand Push-Up, Impossible Dip, Manna —
  `src/lib/advancedSkills.ts`), and 30 more round it out to 50
  (`src/lib/advancedSkills2.ts`): Clap Push-Up, Kip-Up, Back Flip, Front
  Flip, Windmill, Around the World, Handstand Walk, Wall Walk, Superman
  Hold, Side Plank, Copenhagen Plank, Bridge, Turkish Get-Up, Pike Press,
  Rope Climb, Skin the Cat, German Hang, Chest-to-Bar Pull-Up, Wide-Grip
  Pull-Up, Ring Muscle-Up, 90° Push-Up, Jump Pistol, Sissy Squat, Cossack
  Squat, Flag Pull-Up, L-Sit Pull-Up, Typewriter Pull-Up, Toes-to-Bar,
  Inverted Cross, and Victorian Cross. To keep 42 skills' worth of data
  tractable, most of the 30 newest ones share one of two generic
  progressions (`SimpleSkillStage`: none → developing → full, or
  `AssistedSkillStage`: none → assisted → developing → full) rather than
  each getting a bespoke stage vocabulary — the original 20 keep their
  specific named stages (tuck, straddle, one-leg, etc).

  If you're actively working on one of the 42 (stage past "none", and you
  have the equipment it needs — Iron Cross and Maltese want rings, Flag
  Pull-Up wants a pole, and so on, checked via `advancedSkillAvailable`), a
  bonus block for it shows up in your regular sessions
  (`advancedSkillBonusSet`), and all 50 are always spinnable on the bonus
  wheel regardless of the daily rotation.

**Progression audit.** A few of the original 8 skills' stage ladders were
missing a rung — fixed:
- Back Lever was missing "one leg" (Front Lever always had it) — added
  between advanced tuck and straddle.
- Human Flag was missing "advanced tuck" (the single-leg-tuck stage) —
  added between tuck and straddle.
- Pistol Squat was missing an explicit "negative" stage between the basics
  and assisted work — added, and the box/bench-negative exercises that used
  to sit oddly in the "none" stage moved there.

Every stage-keyed exercise table's keys are cross-checked against its
skill's stage type at the source level — if you add a stage to a skill,
TypeScript won't catch a table that's missing it (the tables are typed as
`Record<Stage, Exercise[]>`, so a missing key is a compile error), but a
*typo'd* stage name in the separate `STAGE_ORDER` map (`src/lib/stageOrder.ts`)
would silently resolve to nothing at runtime since it's a plain string-keyed
lookup. All 50 skills' stage lists were cross-checked programmatically
against both their type definitions and `STAGE_ORDER` before shipping (zero
mismatches) — worth re-running that check if you add or rename a stage;
it's a few lines: diff each `XStage` union (or `SimpleSkillStage`/
`AssistedSkillStage`) in `types.ts` against `STAGE_ORDER[x]`.

## Trophy road (`/path`)

A Clash Royale-style level path — every level from 1 up shows roughly
what's within reach, grouped into chapters that reuse the same rank titles
shown elsewhere (`RANK_TITLES` in `src/lib/xp.ts`, now with a short flavor
`blurb` per tier too, so "Chapter 3" on the road and your rank badge always
agree and read like an actual progression story, not a spreadsheet). The
data lives in `src/lib/levelPath.ts`: 66 milestones spanning levels 1–66,
hand-placed so every one of the 50 skills gets at least one milestone, and
the 8 foundational skills (plus a few flagship advanced ones) get multiple
as they climb toward "full" — so leveling up keeps paying off on skills you
already have, not just handing out new ones. A handful of plain numeric
milestones (pull-up/dip rep targets) are mixed in for the non-staged
strength numbers. Every node's skill+stage reference was cross-checked
against the real stage tables before shipping.

**Deliberately not strict.** The copy throughout is phrased as guidance,
not requirements — "around level 16" rather than "level 16 required,"
milestones use a sparkle rather than a hard lock icon, and the intro text
says outright that it's "a loose guide, not a checklist." The goal is a
sense of a calisthenics journey with real names and titles attached to your
progress, not a gate you have to satisfy.

**Reachable from everywhere.** The level display is clickable throughout
the app — the level badge in the top nav bar, and the whole XP/streak card
on the Dashboard — both link straight to `/path`. It's also linked directly
from the Dashboard's quick actions.

The screen (`src/app/path/page.tsx`) renders chapters highest-to-lowest —
level 1 ends up at the bottom of the page, higher levels toward the top —
and auto-scrolls to center your current level on open, so you land right
where you are rather than at the very bottom every time. Passed milestones
show a checkmark; your current level gets a pulsing highlight.

## The placement quiz (`SkillAssessmentStep.tsx`)

Onboarding's old "set all 50 skills manually" step is now a genuinely
adaptive quiz by default — manually setting every skill is still fully
available, just no longer the first thing you see.

**This isn't a fixed question list — it's a real-time bisection.** The
question pool (`src/lib/diagnosticQuestions.ts`, 32 questions total) spans
the whole difficulty range, and every question's difficulty is the *exact
same number* the trophy road uses for that skill+stage
(`levelForSkillStage` — one source of truth, so the quiz and the road can
never disagree). The engine:

1. **Asks the easiest question in the whole pool first, then the hardest
   one second** — deliberately bracketing the full range in the first two
   questions rather than guessing near the middle, so the algorithm knows
   almost immediately whether it's talking to a rank beginner, a
   near-expert, or someone in between.
2. **From question 3 onward, always asks whatever remaining question sits
   closest to the midpoint of the current bracket.** A "yes" raises the
   confirmed floor; a "no" lowers the confirmed ceiling; the bracket only
   ever narrows, never re-widens.
3. **Stops the moment the bracket is tight enough** (currently an 8-level
   window) **— never a fixed count.** In practice this means someone who
   answers "no" to both the easiest and hardest question converges in as
   few as 2 questions (`nextQuestion` in `diagnosticQuestions.ts` returns
   `null` the instant the bracket is tight, the pool runs dry, or a 12-question
   safety cap is hit — whichever comes first). I ran this against simulated
   athletes across the full range before shipping it: a true beginner and a
   complete expert both converged in exactly 2 questions; someone in the
   middle took 5.

Every question is a real, checkable yes/no — never "are you flexible?",
always "can you hold a tuck front lever for 5+ seconds?" A "yes" records
that skill at mastery 4 (Consistent) — specific enough to trust, short of
claiming outright mastery; a "no" leaves that skill exactly where it
already was, never a downgrade. **The bracket itself is only used to decide
which question to ask next** — the level you actually land on is computed
by feeding whichever skills got confirmed through the same `effectiveLevel`
floor system everything else in the app uses, so it's grounded in real
skill claims rather than an abstract number.

**The manual picker never went away.** "Prefer to set every skill
yourself?" on the intro screen, and "Fine-tune" on the result screen, both
drop straight into the original full 50-skill `SkillTabPicker` — the same
component, same gated mastery selector, same live level indicator it always
had. The quiz is the new default path, not a replacement for precision.

**Editing later, two ways** (both on `/profile`, in a dedicated "Update
your skills" panel):
- **"Retake assessment"** links back to `/onboarding`, which already
  re-initializes every field from the currently-saved profile — so retaking
  the quiz builds additively on top of existing progress (per the same
  never-downgrade rule above) rather than wiping it out.
- **"I hit a new skill"** opens a lightweight standalone modal
  (`DeclareSkillModal.tsx`) with just the manual picker and a Save button —
  for the common case of "one specific thing changed," without re-running
  the whole quiz. It shows the same level-up celebration as everywhere else
  in the app if the change pushes your level up, and persists via the same
  `saveProfile` call onboarding uses.

**Level is experience only** (`src/lib/sessionXp.ts`, `levelProgress` in
`levelPath.ts`). The assessment and "Declare a new skill" shape your sessions,
never your level — there used to be a "skill floor" that raised the level from
declared skills; it's gone, and so is the gate that blocked claiming solid
mastery above your level (Skill Checks verify claims in training instead).
XP per session: 15 + 4 × the effort points of what you actually did (only
the sets you did; skipped/too-hard earn nothing), so harder skills and
exercises earn more. Bonuses: +40 per skill proven in a Skill Check, +10 per
personal record, +75 when you accept a suggested step up. The XP shown before
a session (`plannedXp`) uses the same formula.

**Taking back a mistake.** In a session, a "too hard" swap has an *Undo*
(guided mode and the list) that restores the exercise and forgets the press.
Afterwards, a "too hard" or skipped row in history has *Actually done*
(`correctToDone`): the record is fixed, the exercise's pressure and the
skill's progress are reversed by exactly what the press did (its stored
fatigue weight) and replaced with a "done", and the exercise's XP is
awarded. Coach insights' "Being eased off" rows have *I can do this*
(`forgetStruggles`), which clears the remembered struggles.

## Skills catalog (`/skills`) and "too hard for your level" suggestions

A dedicated browsing screen for all 50 skills, grouped into six categories
(Levers & Static Holds, Pulling, Pressing & Balance, Core & Compression,
Legs, Dynamic & Flashy — `src/lib/skillCategories.ts`, cross-checked to
cover exactly the 50 skills with no gaps or overlaps). Every skill has:

- An **i** info icon that opens a modal
  (`src/components/SkillInfoModal.tsx`) with a plain-English description of
  what the skill actually is (`src/lib/skillDescriptions.ts` — one written
  for each of the 50), your current self-reported stage, and its suggested
  arc on the trophy road (e.g. front lever: tuck around level 16, straddle
  around 40, full around 61).
- Tapping the skill itself (or "Train this skill" in the modal) sends you
  to the bonus wheel pre-loaded with that skill via `/wheel?skill=<skill>`.

**The same info icon appears everywhere else a skill name is shown, not
just here.** `SkillInfoModal` and a small shared `InfoIconButton`
(`src/components/InfoIconButton.tsx`) are used consistently across:
- The skills catalog above (per-row icon).
- Onboarding's skill picker (`SkillTabPicker.tsx`) — icon next to the
  currently-selected skill's name in the detail panel; the modal there hides
  the "train this" CTA (`showTrainCta={false}`) since navigating away
  mid-setup doesn't make sense.
- The Profile page's "All skills" strip — a small icon in the corner of
  each of the 50 tiles.
- The bonus wheel (`/wheel`) — icon next to the currently-selected skill,
  above the picker row.
- The trophy road (`/path`) — icon next to each milestone's skill+stage line.
- The landing page's wheel demo (`LandingWheelDemo.tsx`) — icon on each of
  its 12 demo-picker chips, with no player level/mastery context (there's no
  account yet) and the train CTA hidden.

`SkillInfoModal` is built to degrade gracefully for exactly this reason —
`playerLevel`, `skills`, and `skillMastery` are all optional props, so the
same component renders sensibly whether it's called with a full real
account (stage, mastery, and the stretch-suggestion logic all show) or with
none of that (just the plain description, as on the landing page).

**One deliberate scoping choice:** the two large horizontal skill-chip
scrollers (onboarding's 50-skill picker and the wheel's ~45-skill picker)
do *not* get an icon on every individual chip — cramming a second small tap
target into that many already-compact mobile chips would make them
error-prone to hit accurately. Each of those screens instead has one
larger, prominent display of whichever skill is currently selected, and
that's where the info icon lives; every skill is still reachable, just via
selecting it first rather than an icon on every chip in a fast scroll.

**Suggesting an easier skill.** If the skill you pick is well beyond where
the trophy road says you typically are — `isSkillAStretch` in
`src/lib/levelPath.ts`, currently "more than 6 levels ahead of you" — both
the info modal and the wheel screen itself show a gentle suggestion instead
of silently sending you in over your head: "this one's a stretch for level
N — [suggested skill] might be a better fit," with buttons for either the
suggested skill or "train this anyway." The suggested alternative
(`suggestEasierSkill`) is the highest-level trophy-road milestone that's
already within your reach and that you haven't self-reported any progress
on yet — so it's tailored to what you specifically haven't started, not a
generic "go do the basics" nudge. Like the rest of the road, this is
advisory, never a hard block — "train this anyway" is always right there.

## Notes / where to extend (skills & path)

- To add a 51st skill: add its `Stage` type (or reuse `SimpleSkillStage`/
  `AssistedSkillStage`) and a `SkillProfile` field in `types.ts`, add it to
  `DEFAULT_SKILLS`, `AdvancedSkill`, `ADVANCED_SKILL_LABEL`, and
  `STAGE_ORDER`; write its exercise table in `advancedSkills2.ts` (or a new
  file) and register it in `ADVANCED_TABLES` in `advancedSkills.ts`; add it
  to the `SKILL_ORDER` arrays in `SkillTabPicker.tsx`, the profile page, and
  the wheel page; optionally give it a `LEVEL_PATH` milestone.
- The trophy road's chapter grouping is derived from `RANK_TITLES`, not
  hardcoded — add a rank tier there and the road picks it up automatically.

## Exercise timer, the bonus wheel, AI tips, and live adjustments

**Per-exercise timer, built for eyes-free use with earphones.** Every
exercise has a **Start** button. Tapping it opens an inline timer parsed
straight from that exercise's own sets/reps text
(`src/lib/exerciseTiming.ts`) — no separate configuration step. Every set —
whether it's the first tap of Start or an automatic continuation — begins
with an on-screen **3-2-1 countdown** so you have a moment to get in
position before anything actually starts.

For timed holds (front lever holds, planche leans, anything with an
explicit or implied duration), the whole exercise runs hands-free once you
tap Start once: countdown → work countdown → rest countdown → countdown for
the next set → work → ... straight through to the last set, with no further
taps needed (`src/components/ExerciseTimer.tsx`). For rep-based exercises
(where "reps" are inherently self-paced) it shows a "Done with this set"
button once the countdown ends — tapping it kicks off the rest countdown
and then automatically counts down into the next set, so only the "I've
done my reps" moment itself needs a tap.

**A deliberately distinct sound for each event**, so you can tell what's
happening by ear alone with earphones in, never needing to look at the
screen (`src/lib/sound.ts`):
- `playCountdownTick` — short, neutral, mid-pitch: each second of the 3-2-1.
- `playGoSound` — a bright ascending double-beep, high register: work starts.
- `playRestSound` — a single low, sustained tone: rest starts, ease off.
- `playCompleteSound` — a rising three-note chime: the whole exercise is done.

In the per-exercise timer, pausing and resuming mid-phase does *not*
re-trigger the countdown — that's reserved for genuinely fresh starts — so
a quick pause to check something doesn't
force you to wait through 3 seconds again.

**Bonus wheel** (`/wheel`, its own screen — linked from the Training page).
Casino-style: pick any of the 50 skills you have equipment for and a
difficulty (Easier / Your level / Harder), then spin. The exercise pool
isn't just one stage's 3 exercises — it combines exercises from *every*
stage of that skill, weighted so stages near your chosen difficulty come up
more often without excluding the rest (`wheelPoolWeighted` in
`src/lib/wheelPool.ts`), landing on 20+ possible segments. A "🔀 Randomize
skill too" button next to Spin picks a random skill *and* difficulty from
whatever you have equipment for, then spins immediately — for when you want
the skill itself to be part of the chance too, not just the exercise and
modifier (`spinRandomSkill` in `src/app/wheel/page.tsx`). Both this and the
regular Spin button funnel into the same `runSpin(pool)`, which takes the
exercise pool as an explicit argument rather than reading it from state —
that's what avoids a re-render race between "the skill/difficulty just
changed" and "the pool for the wheel visual just got set," since both
updates land in the same React batch as the spin actually starting.

The bonus/malus system sits **above** the wheel as two side-by-side
vertical reels — a modifier *type* on the left, its *quantity* on the
right — and both spin the moment you hit Spin, alongside the wheel itself.
They resolve in sequence: the type reel locks in first (2s), then the
quantity reel locks in on a magnitude specific to that type (another
1.2s) — e.g. type "More Sets" pairs with a quantity like "+1"/"+2"/"+3";
type "Multiplied XP" pairs with "x2"/"x3"/"x5"; type "Easy Mode" pairs with
"-2 reps"/"1/2 time"/"-5s hold" — and only *then*, another second later,
does the wheel itself land and reveal the exercise. All three reveals are
pre-decided the instant you hit Spin (`spin()` in `src/app/wheel/page.tsx`)
and just disclosed on a timer, so the sequence is always type → quantity →
exercise, never out of order. There are 10 modifier types spanning 25
distinct type+quantity combinations (`src/lib/wheelModifiers.ts`) — More
Sets, Fewer Sets, More Rest, Less Rest, Bonus Effort, Easy Mode, Bonus XP
(flat), Multiplied XP, the rare golden "🌟 Golden Exercise" (big multiplier,
no downside), and a weighted "No Bonus" that stays the most common outcome.
Modifiers that touch numbers do it precisely (sets via the same parser the
difficulty ±buttons use, rest via the exercise's actual `restSeconds`
field); the effort-based ones append a descriptive cue instead, since reps
vs. hold-time isn't a single mutable number across every exercise format.
Finishing the composed exercise via the same Start-timer button banks bonus
XP (multiplied and/or flat-bonused per the modifier), completely separate
from a regular session's XP/streak/missions (`awardXp` in
`src/lib/sessionComplete.ts`).

**AI exercise tips.** Every exercise (in a session or on the wheel) has an
"AI tip" button. Tapping it lazily fetches — and caches, so it won't
re-fetch — a specific technique cue and the most common mistake for that
exact exercise from a small OpenRouter model (`/api/exercise-tip`). Same
safety scoping as the plan-level coach notes: it's given the exercise and
its prescription only for context and is explicitly told never to change or
repeat back sets/reps — it only ever returns coaching text. Same
`OPENROUTER_API_KEY` setup as below; without it, the button just says AI
tips aren't configured, and everything else keeps working.

**Who may call the AI routes.** All four AI routes (`coach-chat`,
`exercise-tip`, `plan-coach`, `plan-review`) start with
`guardAiRequest` (`src/lib/server/aiGuard.ts`). The client sends its
Firebase ID token through `authedFetch` (`src/lib/apiClient.ts`); the server
verifies it without the Admin SDK (`src/lib/server/firebaseToken.ts`): RS256
signature against Google's published `securetoken` certificates (cached for
their `max-age`), audience = `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, issuer,
expiry, issue/auth time and subject. Missing or bad token → 401. Then
`RateLimiter` (`src/lib/server/rateLimit.ts`, a sliding window in memory)
applies three budgets: per account per route per 10 minutes, per account per
day across all routes (both smaller for guests, since anyone can make a guest
account), and a global per-instance cap per minute. Over budget → 429 with
`Retry-After`. The memory is per serverless instance, so this is best-effort;
a shared store would make it exact (see `docs/NEXT_IDEAS.md`).

**Live difficulty adjustment.** Each exercise also has small **−** / **+**
buttons next to its sets/reps text. These bump the set count up or down for
*that one session* only (`src/lib/exerciseTiming.ts`'s `adjustDetail`) — a
quick "today this felt too easy/too hard" lever, separate from your actual
skill-stage progression (which you change deliberately in onboarding once
you've actually improved). A small "adjusted" tag and reset button appear
once you've changed it.

**The same adjustment via a swipe gesture.** Every exercise row
(`src/components/ExerciseRow.tsx`) can also be pressed and dragged left or
right — drag right past a threshold to make it harder (+1), left to make it
easier (−1), exactly the same underlying `adjustDetail` call the ±buttons
make. A background hint ("Easier −" / "Harder +") fades in behind the card
as you drag, and the card snaps back if you release before the threshold.
The gesture is built on raw pointer events with an early axis-lock: the
first ~8px of movement decides whether the gesture is horizontal (a swipe —
locks in, suppresses the page's default touch scrolling for that gesture)
or vertical (a scroll — releases control back to the browser immediately),
so it coexists with normal vertical scrolling through a long exercise list
rather than fighting it.

**Whole-session feedback now swaps exercises, not reps.** Above the
exercise list, a "How does today's session feel overall?" control ("Too
advanced" / "Feels right" / "Too easy") replaces every skill exercise in
the session with the one right next to it in that skill's difficulty
hierarchy — easier for "Too advanced," harder for "Too easy" — leaving set
counts exactly as prescribed for whichever exercise ends up in place,
rather than adjusting reps on the original exercise. **Warm-up and finisher
exercises are exempt and never change** — they're generic conditioning
that isn't part of any skill's difficulty hierarchy to begin with, and
everyone can do those regardless of level (`HIERARCHY_EXEMPT_SETS` in
`SessionView.tsx`, matched against the set titles "Warm-Up" and "Final
Hits"). This is separate from, and composes with, the per-exercise ± /
swipe reps adjustment — that one still works on whichever exercise
currently occupies a row (original or swapped), the same `adjustDetail`
call as always.

**"Can't do this" — and the difficulty hierarchy behind both features.**
Every non-exempt exercise has a "Can't do this" button that steps it down
one rung, same mechanism as the whole-session control but scoped to a
single row. Both are powered by `src/lib/exerciseHierarchy.ts`: for each of
the 50 skills, every exercise across every one of that skill's stages is
flattened into **one continuous easy-to-hard list** — not just "jump down
a whole stage," which is what used to make "no easier found" so common
even when a genuinely gentler option existed one rung away. The two
"general purpose" tracks that were previously invisible to this
system entirely — Pull Strength and Push Strength, which aren't
stage-tracked skills at all — now get their own hand-ordered hierarchies
built from the same real exercises the generator already uses (dead hang →
rows → negatives → pull-ups → weighted/archer/typewriter variants, and the
equivalent dip/push-up progression). A reverse index maps every exercise
name back to which hierarchy it belongs to and where, built once from
**two equipment extremes** (everything enabled, nothing enabled) rather
than one — some hierarchies (push strength, chiefly) branch into a
completely different list depending on equipment rather than just adding
one item, so indexing only the "everything on" case was silently dropping
every exercise that only exists in the bodyweight-only branch. I measured
the fix directly across all 481 exercises in the 50 skill tables before
shipping it: 0% missing from the index (the exact bug being reported), 90%
now find a genuinely easier variant, and the remaining 10% are correctly
sitting at the true floor of their hierarchy — the one easiest exercise
each skill has to have somewhere.

**Still a best-effort match, not a guarantee** — a small number of generic
drill names (like "Scapula pulls") legitimately appear in more than one
skill's hierarchy, and the index just takes the first match it finds. If
no easier (or harder) variant exists at all, a toast says so rather than
silently failing. A swapped exercise is tagged "(swapped, easier)" (this
now also lights up correctly when the whole-session control is what did
the swapping, not just an individual "Can't do this") and its own ± / swipe
reps adjustment resets to zero, since an adjustment relative to the old
exercise's baseline wouldn't mean anything applied to a different one.

**Not currently supported inside the full-screen guided mode** — swapping
and the whole-session feedback control both live in the checklist view
(`SessionView`/`ExerciseRow`); `FocusTrainingMode` steps through the same
underlying session data but doesn't (yet) expose either control. Adjust
before starting focus mode, or exit back to the checklist to make a change
mid-session.

## Multilingual support (`context/LanguageContext.tsx`)

English and Italian, switchable from the profile screen, with a "Language"
panel showing both as buttons — no page reload, the whole app re-renders
immediately in the new language.

**How it works:** `lib/i18n/en.ts` defines both the translation strings
*and* the structural type (`TranslationDict`) that `lib/i18n/it.ts` is
checked against — this is deliberate, not incidental. Because the type
describes each key's shape as `string` rather than a literal value,
TypeScript enforces that every namespace and key in `en.ts` has a
corresponding entry in `it.ts` (add a key to one without the other and the
build fails), while still allowing the actual translated text to differ
freely. `useLanguage()` exposes a namespaced `t(namespace, key, vars?)`
lookup with `{placeholder}` interpolation for the handful of strings that
need it (`t("dashboard", "welcomeBack", { name: "Marco" })` →
`"Welcome back, Marco"` / `"Bentornato, Marco"` — verified both directions
work correctly, interpolation included, before wiring it in).

**Locale persistence is two-layered.** `localStorage` is the immediate,
always-available layer — it's what a signed-out visitor on the landing
page gets, and what makes the choice stick on reload without waiting on
any network round-trip. For a signed-in account, the choice also writes to
`userDoc.locale` in Firestore, and `LocaleSync.tsx` — mounted once at the
root — reads that field back on load and applies it, so signing in on a
second device picks up the same language rather than defaulting to
English. If no preference exists anywhere yet (a fresh visit, nothing in
storage), the browser's own language is checked once as a sensible
starting guess.

**Scope, stated plainly.** Given the sheer amount of text in an app this
size, I translated the app's core chrome — the bottom/top navigation, the
Dashboard, and the Profile screen (including the language switcher itself)
— to a real, professional standard in both languages, and built the
underlying infrastructure to extend it. I did **not** attempt to translate
every string across all 16 routes and 60+ components. Extending coverage
to another page is mechanical once the pattern is there: add the keys to
both `en.ts` and `it.ts` (the type system will immediately flag if either
is missing something), then swap that page's hardcoded strings for `t()`
calls the same way `Nav.tsx`, `dashboard/page.tsx`, and `profile/page.tsx`
already do.

**The exercise catalog itself — names, set/rep detail text, coaching cues
— stays in English on purpose**, as the shared international skill
vocabulary ("Tuck front lever holds," "4 x max hold" reads the same to any
athlete regardless of language, the way "muscle-up" or "planche" already
do in Italian fitness communities). **But the how-to descriptions
(`localizedDescription()` in `exerciseTiming.ts`) are fully translated —
all 175 of them**, everywhere a description is shown: the exercise detail
modal (checklist, guided full-screen mode), the bonus wheel, and the
landing page's live demo wheel. Rather than adding an `descriptionIt`
field to all 577 individual exercise objects (touching that many entries a
second time), it's one flat dictionary keyed by the exercise's exact
English name — `exerciseDescriptions.it.ts` — so a single lookup covers
every table that reuses the same exercise name across different skills'
stages. I verified coverage programmatically before shipping it: of the
175 unique exercise names that currently have an English description, all
175 have a matching Italian one — zero missing, zero orphaned entries in
the Italian file with no English counterpart. The lookup falls back to the
English text for the roughly 350 exercises (the two larger advanced-skill
tables) that don't have a description in *either* language yet, so nothing
ever renders blank.


## The skill wall (`SkillWall.tsx`)

On `/profile`, alongside the skill radar chart and XP-over-time chart, a
GitHub-contribution-graph-style grid: all 50 skills as one square each, in
a dense 10-column grid, shaded from empty (untouched) through four
increasingly bright levels — same visual language as a commit heatmap, but
the "activity" being shaded is skill progress rather than daily commits.

**Brightness is stage progress discounted by mastery, not just stage
alone.** A skill sits at `stageIndex / (totalStages - 1)` — how far along
its own ladder it is, normalized so a 3-stage skill and a 6-stage skill
both reach "fully lit" at their own respective top stage — then that
fraction is scaled by `mastery / 5`. The result: claiming "Attempted" on
an advanced stage lights the square dimly, while a stage you've actually
consolidated at mastery 5 lights it at full brightness, even if it's an
earlier stage than something else you've only attempted. I verified this
scales sensibly across skills with very different stage-ladder lengths
before wiring it in (a 3-stage skill and a 6-stage skill both correctly
reach the brightest bucket at their own top stage, not skewed by ladder
length).

Every square is tappable and opens the same `SkillInfoModal` used
everywhere else skill details are shown (the skills catalog, onboarding,
the wheel, the trophy road) — no new detail UI to maintain, just another
entry point into the existing one. A "Less → More" legend underneath
matches the convention directly, and a running "N/50 lit" count sits next
to the section title.

## Focus-targeted warm-ups (`warmupFinisher.ts`)

The Warm-Up block isn't drawn from one generic mobility pool regardless of
what's being trained — it's picked to actually open up whatever's relevant
to *today's* focus. Every drill in `MOBILITY_POOL` is tagged with the
area(s) it targets (wrists, shoulders, scapula, thoracic spine, chest,
hips, hamstrings, ankles, grip, core), and each of the 10 focus tracks has
its own short list of priority areas (`FOCUS_AREAS`) — front lever pulls in
scapula/shoulders/hamstrings/wrists, planche and handstand lean hard on
wrists, leg day gets hips/ankles/hamstrings, and so on.

`pickWarmup` picks one drill per priority area in turn, matched against
each drill's *primary* tag (its first-listed area) — not just "highest
total overlap score" ranked across the whole pool. That distinction matters:
an earlier version of this scored every drill by how many tags it shared
with the focus, which let multi-tagged generalist drills (a shoulder
stretch that also happens to touch wrists) consistently outscore and crowd
out genuine specialists (dedicated wrist-circle drills) — so a
planche/handstand warm-up could go through dozens of days without ever
surfacing real wrist prep, despite wrists being the single most important
area for either skill. Picking by primary-area-per-priority-slot instead
guarantees actual coverage of each relevant area. I verified this directly
before shipping it: all 10 focus tracks produce genuinely differentiated,
anatomically-relevant selections, and planche/handstand specifically now
include a dedicated wrist drill in every case rather than none. A
date+focus-seeded pick among tied candidates still varies which specific
drill covers a given area from session to session.

**Warm-Up (and Final Hits) are the one place level/difficulty controls
don't apply.** Neither the whole-session "too advanced/too easy" feedback
nor the per-exercise "Can't do this" swap touches these two blocks — see
"Whole-session feedback" above — because they're generic conditioning
everyone can do regardless of level, not part of any skill's difficulty
hierarchy to begin with.

## Full-screen guided training (`FocusTrainingMode.tsx`)

"Start Training" at the top of a session (`SessionView.tsx`) launches a
full-screen, one-exercise-at-a-time guided mode instead of the scrolling
checklist — for actually training through a session hands-on rather than
managing a list.

- **A stepper across the top** shows one segment per exercise in the
  session (color-coded: emerald = completed, orange = current, dim = still
  ahead), plus "Next: <exercise name>" so you always know what's coming.
- **Below that**, the current exercise's set category (Warm-Up / Main Focus
  / Accessory / Finisher), its name, an **i** info icon opening exercise
  details (sets/reps, cue, rest, and the AI tip button —
  `ExerciseDetailModal.tsx`), and the same per-exercise timer used
  elsewhere in the app (`ExerciseTimer.tsx` — countdown, hands-free
  auto-continue through sets, distinct go/rest/complete sounds; see the
  "Per-exercise timer" section above).
- **Progresses automatically, with a rest in between**: finishing an
  exercise's timer (`onComplete`) marks it done on the stepper and — unless
  it was the last exercise — drops into a dedicated rest countdown before
  the next one starts, rather than jumping straight there. The rest
  duration reuses that exercise's own `restSeconds` (the same number its
  set-to-set rest already used), clamped to a sensible 20–90s window so a
  warm-up drill's short set-rest doesn't produce an unrealistically brief
  transition and a heavy hold's long rest doesn't stall the session —
  shown full-screen with a countdown, what's coming up next, and a "Skip
  rest" button for whenever the prescribed rest isn't needed. It respects
  Pause the same way the exercise timer does. Manual **Back** / **Next**
  buttons are also always available, for skipping ahead or reviewing a
  previous exercise; **Next** marks the current exercise done — and still
  triggers the same rest before the next one — exactly like its timer
  finishing would, since you're the judge of "done enough," not the timer.
  Tapping **Back** during that rest cancels the transition and returns you
  to the exercise you just finished, rather than skipping past it to the
  one before.
- **"I'm tired"** eases the current exercise and everything left in the
  session, mid-training, without stopping to think about it. It's the same
  exercise-hierarchy stepping the "Can't do this" swap and the checklist's
  whole-session feedback use — `findEasierExercise` from
  `src/lib/exerciseHierarchy.ts` — just applied in bulk from wherever you
  currently are through the end, and, like the whole-session control,
  Warm-Up and Final Hits are exempt (`HIERARCHY_EXEMPT_SETS`, now shared
  across all three difficulty controls from one place rather than
  duplicated). Swapped exercises are tagged inline ("Swapped in — something
  gentler") so it's clear what changed; a toast confirms how many exercises
  actually eased, or says plainly if everything left was already at its
  easiest — tapping it a second time tries to step down another rung from
  wherever things currently stand, for "I'm *really* tired." The
  live "time left" estimate in the header updates immediately to reflect
  whatever's actually left after easing, not the original harder plan.

- Finishing the last exercise (by timer or by tapping Next) shows a
  completion screen with **Finish & log session**, which reuses the exact
  same `completeSession` XP/streak-awarding flow as the classic checklist's
  "Complete Session" button — so it doesn't matter which mode you actually
  finish a session in.
- **Not currently wired into paired training** (`/pair`'s two side-by-side
  `SessionView`s) — `onStartFocusMode` is an optional prop, so it's simply
  omitted there rather than attempting to guide two simultaneous sessions
  through one full-screen flow, which would need its own design.

**The session lives above the page, not inside it, so it survives
navigation.** `TrainingSessionContext.tsx` — mounted once at the very top
of `layout.tsx`, alongside Auth and Toast — owns the active session,
whether it's expanded (full-screen) or minimized (bubble), whether it's
paused, and the XP-awarding completion flow itself. `FocusTrainingMode`
no longer takes `session`/`onExit`/`onFinish` props; it reads everything
from `useTrainingSession()` and is rendered **unconditionally** once,
globally (`TrainingSessionOverlays.tsx`) — tapping the header's minimize
chevron doesn't unmount it, it just toggles a `hidden` class, which is the
whole trick: React state (which exercise you're on, what's been completed,
even the per-exercise timer's own internal countdown) survives being
hidden, because hiding a DOM node with CSS never unmounts the React tree
underneath it. Navigating anywhere else in the app — Profile, Skills,
wherever — genuinely doesn't touch any of this.

**Pause vs. minimize are two different, complementary things — deliberately.**
Minimizing (the bubble) does **not** stop the clock: the current exercise's
timer keeps running in the background exactly as it would if the screen
were still open, sounds included, since a JS interval doesn't care whether
its DOM is visible. That's intentional — it's how a real background workout
timer should behave. **Pause** is the explicit control for actually
freezing it: `ExerciseTimer` takes an `externallyPaused` prop that halts its
countdown/interval and disables its own play/resume button without
resetting any of its state, so resuming picks up from the exact second it
left off. The pause toggle lives in the `FocusTrainingMode` header and,
identically, right on the bubble itself — pausing from either place is the
same context state.

**The draggable bubble** (`TrainingBubble.tsx`) appears whenever a session
is active but minimized. It shows the current exercise name, a pulse icon
when running or a pause icon when paused, and can be dragged anywhere on
screen (raw pointer events, clamped to the viewport) or tapped to re-expand
— a small movement threshold distinguishes an intentional drag from a tap,
the same technique used for the exercise-row swipe gesture elsewhere in the
app. It also carries its own inline pause/resume button and an "end
session" button (with a native confirm, since discarding loses unsaved
progress and isn't reversible) so you never have to reopen the full screen
just to pause or bail out.


**Push, App Check, Remote Config** (all on Firebase's free plan; setup in the
README).
- *Push* (`src/lib/pushClient.ts`, `src/lib/server/push.ts`): each device's FCM
  token is stored in `users/{uid}.pushTokens` with `notifications.tz`. The
  server sends data-only web pushes through the FCM HTTP v1 API and reads the
  tokens through the Firestore REST API, both with a service-account access
  token minted with Node crypto (`googleAuth.ts`, no Admin SDK). `public/sw.js`
  shows them unless the app is focused. `/api/push/ping` sends nudges and
  train-together invites (sender must be in the recipient's friends list, text
  in the recipient's language); `/api/push/reminders` (Bearer `CRON_SECRET`,
  called hourly by `.github/workflows/reminders.yml`) reminds each athlete at
  their local reminder hour, once a day, unless they've trained
  (`reminderSchedule.ts`). Gone tokens are pruned. With push active, the local
  in-app reminder timer stands down. Signing out removes the device's token.
- *App Check* (`firebase.ts`, `src/lib/server/appCheck*.ts`): Fraud Defense
  (reCAPTCHA Enterprise) with `NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_KEY`, or classic
  reCAPTCHA v3 with `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`; `authedFetch` sends
  the token, and the AI and push routes verify it against the App Check JWKS
  (issuer/audience = the project number). `APP_CHECK_MODE`: off / monitor
  (log only) / enforce.
- *Remote Config* (`src/lib/tuning.ts`, `RemoteConfigLoader.tsx`): XP values,
  effort thresholds and two switches (global board, AI coach chat), each
  with a default and an allowed range; invalid values are ignored.
  `remoteconfig.template.json` is generated from the defaults (a test keeps
  them in step).

**Effort points** (`src/lib/effort.ts`). effort = sets × difficulty (1–5)
× load (1 for a normal set; 1.2–1.4 for 12+ reps or 30+ s; ×1.3 per side).
Difficulty is a skill exercise's stage level on the trophy road (one scale
across skills), else its rung on its strength ladder; warm-ups 0.5,
finishers 1.5. Low-rep sets of hard exercises still count as full sets.
- *Fatigue* = effort done ÷ planned, at the moment of "too hard" or a skip,
  stored on the feedback. `feedbackWeight` scales the learning: full weight
  up to 40% through, down to 0.35 by 85%.
- *"I'm tired"* (`planEaseUp`) cuts what's left by 50% / 35% / 20% (before
  35%, 70%, after): easier rungs first (at no more sets, and only if
  lighter), then a set off the heaviest; never the warm-up or the Skill
  Check, never below 2 sets except near the end.
- *Finish here* between sets logs only the sets done (`setsDone`): counted
  as done with a small, fatigue-weighted signal; mastery neither credited
  nor blamed; totals count only those sets.
- *Balanced sessions*: each logged session stores planned/done effort and
  whether "I'm tired" was pressed (`effortHistory`, last 8). Once you've run
  out in 2 of the last 6, `effortCapacity` (median of those, raised by full
  sessions since) caps the session at +10%: accessory sets are trimmed
  first, then main-focus ones; never the warm-up, the Skill Check or the
  main skill's first exercise. Today and the session page say how much
  lighter.

**Interruptions and the background** (`src/lib/activeSession.ts`,
`src/lib/backgroundSession.ts`).
- *Kept on the device.* The session in progress (`barquests:activeSession`:
  the session, start time, pause, and guided progress — step, done/skipped
  steps, swaps, too-hard feedback, timer logs, Skill Check results and
  clips) and the running exercise timer (`barquests:activeTimer`: step, set,
  phase) are saved as they change, not every second. Per account, ignored
  after 12 h, cleared on finish or discard. On load the context restores it
  behind the resume bubble; `/dashboard?resume=1` (the notification's link)
  reopens guided mode directly.
- *Clock-based timers.* Both the exercise timer and the between-exercise
  rest store an end time and recompute on every tick and on
  `visibilitychange`, so throttled or suspended timers catch up instead of
  drifting; saved timers are end times too, so time away counts. A restored
  interruption is marked as background time, so timing learning ignores it.
- *Screen wake lock* while guided mode is open (re-taken when you come back).
- *"Training in progress" notification* (tag `barquests-training`) when the
  page is hidden: the exercise and set, or "Rest until 18:42 · Up next", or
  "Paused"; closed when you're back or the session ends. Needs notification
  permission (iOS: installed app, 16.4+). An end time, not a countdown — a
  hidden page can't be relied on to update it.
- *Lock-screen controls* (opt-in) also get `setPositionState`, so the media
  notification draws the rest as a progress bar.
## Estimated session time (`estimateSessionMinutes`, `exerciseTiming.ts`)

Every session preview — the checklist header (`SessionView.tsx`, next to
"Est. reward"), the `/plan` page's expanded day cards (same component, so
this comes for free), and a live "time left" readout in the guided
full-screen mode's header — now shows a rough total duration in minutes,
not just the XP reward.

It's built on the same `parseTiming` every per-exercise timer already
uses, not a separate guess: for a timed hold, it's sets × target seconds +
set-to-set rest; for rep-based work (self-paced, so there's no countdown to
sum) it estimates from whatever rep count the exercise's own detail text
mentions (a range like "8-10 reps" averages to 9) at roughly 3.5 seconds
per controlled rep, falling back to a reasonable default only if nothing
parses. A between-exercise rest is added on top of that, using the *exact
same* clamped constants (`MIN_BETWEEN_EXERCISE_REST` / `MAX_BETWEEN_EXERCISE_REST`,
20–90s) that the guided mode's real rest countdown uses — moved into
`exerciseTiming.ts` specifically so the estimate and what actually happens
during training can't drift apart into two different numbers. I ran it
against several real generated sessions before wiring it in: full 9-10
exercise sessions land around 40-50 minutes, matching what a real
skill-focused calisthenics session actually takes.

The guided mode's header shows **time remaining**, not the fixed total —
`estimateExercisesMinutes` (the flat-array core both this and
`estimateSessionMinutes` are built on) is recomputed from wherever you
currently are in the step list, so the number counts down realistically as
you move through the session rather than staying frozen at the start-of-session estimate.

## Training screen reorganization

`/training` and `SessionView.tsx` had accumulated a lot over the course of
this project — the session-wide difficulty control, collapsible-worthy
warm-up/finisher content, AI review, the bonus wheel link — all stacked as
always-visible blocks. Reorganized for less scrolling and a clearer
default view, without removing any capability:

- **Collapsible exercise sections.** Each block (Warm-Up, Main Focus,
  Accessory, Final Hits) is now its own accordion section with an exercise
  count next to its title. Warm-Up and Final Hits — the same
  everyone-can-do-these content every session, per the earlier
  focus-targeted-warmup work — start collapsed; Main Focus and Accessory,
  the part that actually changes day to day, start open. Since this lives
  inside the shared `SessionView` component, `/pair` and `/plan` picked up
  the same collapsing for free, no separate changes needed there.
- **The difficulty control moved into a modal.** "How does today's
  session feel?" used to be permanently visible taking real vertical
  space; it's now a small "Adjust today's difficulty" button that opens a
  modal, and once something other than the default is chosen, the button
  itself relabels to show the active state ("Difficulty: Too advanced")
  so it's still visible at a glance without needing the whole control
  taking up permanent space.
- **The focus picker collapses to one line.** Instead of always showing
  every available focus track as a row of chips, the page now shows just
  "Focus: Front Lever · Change ▾" — tapping it expands the same chip
  picker that was always there. Most days, the auto-picked focus is the
  right one; the full picker is one tap away when it's not.
- **A floating "Start Training" button.** Once the on-page Start button
  scrolls out of view (past 280px of scroll), a floating pill button
  appears bottom-left with the same action, so starting the session
  doesn't require scrolling back to the top after reviewing the exercise
  list. It's deliberately positioned bottom-*left* and only renders when
  there's no session already in progress — the persistent training bubble
  (bottom-right, shown only when a session *is* in progress) and this FAB
  are mutually exclusive by the conditions that show them, so they can
  never visually collide.
- **AI Review and the bonus wheel link** moved from two full-width stacked
  blocks into one compact two-column row — same actions, less scroll.

## About page (`/about`)

Linked from Profile ("About, privacy & support the developer") and from
the signed-out landing page footer — accessible whether or not you're
logged in, since privacy/cookie information should be readable before
someone even creates an account.

- **Who made this** — Michele Pulvirenti, with links to
  [Ko-fi](https://ko-fi.com/michelepulvirenti),
  [GitHub](https://github.com/MikeCheek), and the
  [portfolio site](https://michelepulvirenti.vercel.app/).
- **Privacy notice** — states plainly what's actually collected (Google
  account info, plus everything you enter: body stats, equipment, skills,
  sessions, streaks, friends), what it's used for, and — this is the part
  worth calling out specifically — an accurate account of the *one*
  third-party data flow that exists: when you use an AI feature (exercise
  tips, plan coaching, AI plan review), only exercise names and a short
  skill/equipment summary go to OpenRouter, never your name, email, or
  photo. Nothing here is guessed or templated; it describes exactly what
  the code in this repo actually does.
- **Cookie policy** — I audited the codebase for this rather than writing
  generic boilerplate: BarQuests sets no tracking or advertising cookies
  at all (`grep`-confirmed zero `document.cookie` or `sessionStorage`
  usage anywhere in the app). What it does store locally is exactly three
  things, named specifically — Firebase Authentication's own session
  storage, the `barquests:locale` language preference, and the
  `barquests:lastReminderIndex` rotation index — which are the only two
  `localStorage` keys the app ever actually writes.
- **Other useful info** — a brief not-medical-advice note (genuinely
  relevant for a physical training app), the tech stack, and where to
  report a bug or idea.

## AI plan review (`/api/plan-review`, `PlanReviewButton.tsx`)

A "Review with AI" button on `/training`, right below today's session, that
sends the actual generated session — not a fresh AI-authored one — to a
second AI endpoint (following the exact same OpenRouter conventions as the
existing `/api/plan-coach`: JSON mode with a plain-text fallback,
`<think>`-block stripping, smart-quote/trailing-comma repair, balanced-brace
extraction as a last resort) and gets back a **1-10 score**, a short
written assessment, and zero or more **suggested exercise substitutions**.

**The review is genuinely informed by the day's context, not generic.**
The request includes today's focus label, a short skill summary scoped to
what's actually relevant (pull-up/dip max reps, which track is being
trained — not all 50 skills dumped in), and which equipment is actually
available, so a suggestion can't recommend something the athlete can't
physically do.

**Every suggestion is scoped to one exact exercise slot**, referenced by
the same `setTitle-index` key the rest of the app already uses internally
— the model is instructed to only ever reference a key it was given, and
the server-side validation drops anything that doesn't (or that's missing
a name/detail), so a slightly malformed model response degrades to fewer
suggestions rather than a broken or mismatched substitution. I tested this
validation directly with a deliberately messy simulated response (an
out-of-range score, an invalid key, an incomplete suggestion) before
shipping it — the score correctly clamped to 10 and the two bad
suggestions were dropped, keeping only the one valid one.

**The athlete decides, per suggestion, not all-or-nothing.** Each proposed
change shows the original exercise struck through next to the AI's
replacement and its one-sentence reasoning, with a toggle defaulting to
"approved" that can be individually unchecked — "Apply (N)" only touches
the ones still checked. Approving nothing and closing the panel leaves the
session completely untouched. Applying builds a new session by copying the
original and only replacing the approved slots' name/detail, keeping the
original `restSeconds` (the model isn't asked to invent rest timing) — this
new session becomes what `/training` displays and what "Start Training"
hands to the guided full-screen mode, but it's swapped at the page level,
not written back into `SessionView`'s own internal override state, so it
composes cleanly with switching the day's focus (which resets it) rather
than leaving a stale AI edit behind for a different track.

**Scoped to `/training` only** — the daily session is the highest-traffic,
most natural target for this. It isn't wired into the multi-day `/plan`
preview or paired sessions on `/pair`; extending it there would mean
running the same review per day or per side, which is a reasonable future
extension but a deliberately separate scope decision here, not an
oversight.

## Challenges (`lib/challenges.ts`, `/challenges`)

A challenge is data: an id, a name, a scheme and its blocks (one per round) of library exercises with their own sets and rest. To add one, append it to `CHALLENGES` and put its blurb in `phrases.it.ts`; `tests/challenges.test.ts` checks the rest. Never rename an id: nudges and saved sessions store it.

- **Ladders** are written as a rep count per set: `7 x 1-2-3-4-3-2-1 reps`. `repLadder` (`exerciseTiming.ts`) reads them, and needs three numbers or more so `8-10` stays a range. The set count must match the number of steps.
- **Learning**: a challenge's numbers aren't picked for the athlete, so its blocks don't feed `exerciseStats` or skill progress (`isChallengeSet`). "This hurts" still does. Reps, records and XP count as usual.
- **Sending one** uses the `h-challenge` nudge, which carries only the id; no Firestore rule changed.

## Friends, pairing, and read-only friend profiles

Several real gaps closed at once here, all building on infrastructure that
mostly already existed rather than starting from scratch.

**Notification prompt on login.** `NotificationPrompt.tsx`, shown on
`/dashboard`, appears exactly once for an athlete who's never made a
choice about notifications at all (`userDoc.notifications === undefined`)
— turning them on, turning them off, or dismissing all count as "decided"
and the prompt never reappears; Profile's reminder settings are always
there afterward if they change their mind.

**Remove a friend.** The backend function (`removeFriend` in `store.ts`)
already existed with no UI attached to it — `FriendsPanel.tsx` now has a
remove button per friend row with a confirm, since it's not reversible
from that side (removing only deletes your own copy of the relationship;
see the function's own comment on why the mirrored side is left for the
other person to remove on theirs).

**Friend profile pages** (`/friend/[uid]`) — tap any friend's name to see
a read-only view of their level, rank, streak, total sessions, total XP,
skill radar, and skill wall. This required actually expanding what's
public: `PublicProfile` used to carry just name/level/streak/friend code;
it now also carries `xp`, `totalSessionsCompleted`, `skills`, and
`skillMastery`, populated at both places that already sync a public
profile (`sessionComplete.ts` on every session completion, and
`ensureFriendCode` on login) from data those functions already had on
hand — no new reads added anywhere.

**Pairing invites are a genuinely different kind of ping, not just a
worded nudge.** `Ping` gained a `kind: "nudge" | "pairing_invite"` field
and (for invites) a `pairingCode`. `PingsListener.tsx` branches on it:
nudges keep the existing toast-and-auto-dismiss behavior; a pairing
invite renders as a **persistent Accept/Decline card** that stays until
actually acted on. Accepting calls `joinPairing` immediately (not
deferred to page navigation) and only then routes to `/pair?code=...`,
which picks up the already-joined pairing via that query param rather
than asking the person to re-enter a code they already accepted.

**The "how many bars" question and alternating turns.** Once both people
are linked, before any session is generated, the host is asked "1 bar" or
"2 or more" (`PairingDoc.barCount`, `setPairingBarCount`) — the guest sees
a waiting state until the host answers, since it's a property of the
shared physical space. With 2+, nothing changes from before. **With
exactly 1**, `applyAlternatingBarTurns` in `trainingGenerator.ts` adjusts
only the tracks that actually contend for a shared bar — Front Lever, Back
Lever, Muscle-Up, and Pull Strength — roughly doubling the rest period on
those specific exercises (the rest window now needs to cover both your own
recovery *and* your partner's turn on the same bar) and labeling that
block "(alternate turns on the bar)". Planche, Handstand, Legs, Core, Push
Strength, warm-up, and the finisher are untouched, since none of those
compete for the same bar. I tested this against a real generated paired
session before wiring it in: Push Strength (dips, not bar-dependent) came
through with identical rest times; Pull Strength's rest correctly doubled
and picked up the alternating label.

**Two honest limits, stated plainly rather than glossed over:**
- **There's no backend push service in this app** — no Firebase Cloud
  Functions, no FCM. "Notification on the friend's phone," for both
  nudges and pairing invites, works through the existing real-time
  Firestore listener (`PingsListener`, mounted globally) firing a local
  browser notification — which only works while their app is open or
  recently backgrounded. True push delivery to a fully closed app would
  need real server infrastructure, which is a different scope of project
  than this client-only rebuild.
- **"Synchronized" doesn't mean a live turn-by-turn timer keeping both
  phones in lockstep.** Building that (shared real-time turn state, whose
  turn it is right now, live countdown synced across two devices) would be
  a substantially larger feature on its own. What's actually built is a
  session-generation-time adjustment — the rest periods and labeling are
  set up to make sense for alternating, but each person's phone still runs
  their own independent guided session; nothing enforces the literal
  timing of the handoff between you in real time.

## Toast notifications (`context/ToastContext.tsx`)

Every info/success/warning/error message in the app funnels through one
shared system rather than each screen inventing its own inline banner: a
`ToastProvider` (mounted once, at the very top of `layout.tsx`) and a
`useToast()` hook exposing `.info(message)` / `.success(message)` /
`.warning(message)` / `.error(message)`. Toasts stack in a fixed
**top-center** viewport (`z-[200]`, above modals), each with a type-specific
icon and color, safe-area-aware positioning so they never collide with the
status bar on an installed PWA, and auto-dismiss (3.5s for info/success,
5.5–6.5s for warning/error — errors need a beat longer to actually read)
alongside a manual dismiss button. `ToastProvider` wraps `AuthProvider` in
the layout specifically so `AuthContext` itself can surface a toast on a
failed sign-in, not just components further down the tree.

**What's already wired onto it**, replacing what used to be one-off inline
banners or — in a few cases — silent failures with no feedback at all:
- `PingsListener.tsx` — friend pings, which used to render their own
  bespoke fixed top banner, now go through the same toast system as
  everything else.
- `SessionView.tsx` — the "no easier exercise found" message when a
  "Can't do this" swap has nowhere left to go.
- `FriendsPanel.tsx` — add-friend success/error, and a "Copied!"
  confirmation on the friend-code copy button that previously gave no
  feedback at all.
- `pair/page.tsx` — join-pairing errors (bad code, code not found, joining
  your own code).
- `onboarding/page.tsx` and `DeclareSkillModal.tsx` — both had a
  `saveProfile` call with **no error handling whatsoever**; a failed save
  used to leave the Save button stuck with zero indication anything went
  wrong. Both now show an error toast and reset cleanly.
- `AuthContext.tsx` — sign-in/sign-out failures (a blocked popup or network
  failure used to fail completely silently); a merely-cancelled popup is
  deliberately *not* toasted, since closing a sign-in popup isn't an error.
- `ReminderSettings.tsx` — a toast on notification-permission denial (in
  addition to, not instead of, the persistent inline explanation next to
  the disabled toggle — see the distinction below) and a confirmation when
  the test-reminder button is pressed.

**What's deliberately still inline, not toasted, and why:** a toast is for
something that just *happened* — a transient event. Anything that's
ongoing *state* the person might come back and look at later stays where
it is: `ReminderSettings`' explanation of *why* the toggle is currently
disabled, the wheel's "+N XP banked!" result line that stays visible
alongside the completed exercise, `ExerciseTipButton`'s "AI tips aren't
configured" message tied to that specific button. Converting persistent
state into a toast would just make it disappear before it's answered the
question it exists to answer.

**Not migrated, on purpose:** a couple of existing `.catch(() => {})`
blocks — `sessionComplete.ts`'s public-profile sync after finishing a
session, `AuthContext.tsx`'s friend-code backfill on load, `PWARegister`'s
service worker registration — are explicitly best-effort background
operations already commented as such in the code; surfacing a toast for
"your public profile sync silently failed" would be more alarming than
useful for something the user never directly triggered and that degrades
gracefully on its own. This was a deliberate line, not an oversight: not
every caught error deserves a toast, only ones tied to something the
person actually just did.

## Celebration animations


Level-ups and streak milestones show a full-screen animated
celebration (`src/components/CelebrationOverlay.tsx`) right after you
complete a session — tap anywhere to dismiss, or it auto-dismisses after a
couple of seconds. If both happen at once (e.g. a session pushes you to a
new level *and* extends your streak), they queue and show one after another
rather than overlapping.

- **Level up** — confetti burst + your new level number.
- **Streak increased** — a pulsing flame with the new count.
- **Streak unfrozen** — a distinct animation from a plain increase: this
  fires when you had a gap since your last session, but *every* day in that
  gap was a day you'd marked as a rest day (from the weekday picker in
  onboarding). The streak logic (`src/lib/sessionComplete.ts`,
  `resolveStreak`) treats scheduled rest days as "frozen" rather than
  "missed" — so training again on your next scheduled day continues the
  streak instead of resetting it, and this animation calls that out
  explicitly rather than looking identical to a normal day-over-day
  increase.
- **Streak restarted** — a duller, shake-animated card when the gap
  included at least one day you *had* scheduled to train but skipped —
  that's a genuine break, and the streak resets to 1.
- **Streak started** — the first time you ever complete a session.

## Training reminders & friend nudges

**Reminders** (Profile page → "Training reminders"): toggle on, pick a time,
and you'll get a local notification once a day with a different fun
punch-line each time (30+ of them, Duolingo-style, in
`src/lib/reminderMessages.ts` — add your own there). There's also a "send me
a test reminder now" button.

**Be aware of a real limitation:** this is implemented with the browser's
`Notification` API and `setTimeout`, scheduled client-side in
`src/lib/notifications.ts` — there is no backend push service in this app.
That means reminders only fire while a tab or installed-PWA instance has been
open recently enough to keep the timer (or the service worker) alive. It
will **not** wake up a fully closed app the next day the way a native app's
push notifications would. For genuinely reliable "notify me even if the app
is closed" delivery, you'd need to add:
1. Firebase Cloud Messaging (FCM) — register for a token client-side
   (`firebase/messaging`, `getToken()`) and store it on the user's doc.
2. A scheduled Firebase Cloud Function (Cloud Scheduler trigger) that reads
   everyone's reminder time + FCM token once a minute/hour and calls
   `admin.messaging().send()` for anyone due.

That's a genuine backend service outside this Next.js app (needs the
Firebase Blaze plan and a separate `firebase deploy --only functions`), so
it's intentionally left out of this build rather than shipped half-tested —
the current local-notification version is fully functional and needs zero
extra setup, it's just not guaranteed-delivery.

**Friends** (Friends tab → top section): every account gets a permanent
6-character friend code (`users/{uid}.friendCode`, backfilled automatically
on load if missing). Share it, or enter someone else's, to add each other —
adding is mutual: it writes to both people's `users/{uid}/friends`
subcollection in one batch. From your friends list you can:
- **Nudge** — opens `NudgeSheet`: a random line that fits the two of you
  (`lib/nudges.ts`: their streak, level, a skill they've started, this week's
  sessions and XP), by mood (friendly / cheeky / challenge) with a reroll, or
  a message of your own (80 characters). It drops a ping
  (`users/{uid}/pings`) in their inbox; a ready-made one carries its template
  id and values (`nudge`), so `PingsListener` and the push route render it in
  the *recipient's* language (`message` keeps an English copy for older
  versions). Both sides re-check it with `validNudge`; the push route also
  puts in the real sender's name.
- **Train together** — creates a pairing code (same mechanism as the
  standalone "Create a code" flow) and sends a nudge containing that code, so
  your friend gets pinged with an invite instead of you having to message
  them the code separately.

## AI coach notes and tips (optional, via OpenRouter)

Two features share the same OpenRouter setup: the Plan page's optional "Add
AI coach notes" toggle (a short intro + one line per day), and the per-exercise
"AI tip" button available everywhere an exercise is shown (a specific
technique cue + common mistake, fetched on demand — see the exercise timer
section above for details on that one). Both follow the same reasoning
below.

**What the LLM does and doesn't do.** The actual training plan — which days
you train, what focus each day gets, which exercises and how many sets/reps
— is always produced by the deterministic generator (`src/lib/planGenerator.ts`
+ `src/lib/trainingGenerator.ts`), the same one used everywhere else in the
app. It's rule-based, matched exactly to your equipment and skill stage, and
has zero risk of hallucinating an exercise or a rep count. The LLM is called
*after* that plan already exists, and its only job is to write a short intro
line and one short encouragement per training day — text, not prescriptions.
It's given the finished plan and explicitly told not to invent or change any
exercise. If it returns something that doesn't parse as valid JSON, the app
just shows the plan without notes rather than guessing.

This is a deliberate scoping decision: letting a general-purpose LLM freely
prescribe sets/reps/exercise selection in a physical training app is a real
correctness and safety risk (invented exercise names, unsafe progressions,
ignoring your equipment). Keeping that part rule-based and using the model
only for motivational framing gets the "feels personalized" benefit without
that risk.

**Robustness.** Free-tier models (especially reasoning-style ones like
DeepSeek R1 variants) are the least predictable about output format —
they'll wrap JSON in markdown fences, add a `<think>...</think>` reasoning
block ahead of the answer, use smart quotes, add a trailing comma, or ramble
before/after the JSON despite being told not to. The route now defends
against all of that before giving up: it requests strict JSON mode where the
model supports it, strips `<think>` blocks and code fences, normalizes smart
quotes, drops trailing commas, and as a last resort extracts the first
`{...}` block out of surrounding prose. It also handles the newer
multi-part `content` array format some providers return instead of a plain
string.

**Debugging.** Every call logs to the server console (visible in your
terminal for `next dev`/`next start`, or your host's function logs in
production) — tagged `[plan-coach]`, always, whether it succeeds or fails.
That includes the model actually used (OpenRouter's routed model can differ
from the one you requested), whether the response got cut off by the token
limit (`finishReason: "length"` — the most common real cause of unparseable
output, since a truncated response is cut off mid-JSON), and the raw content
returned. If notes still come back unusable, check those logs first — they
tell you exactly what the model sent back.

**Setup.** Add to `.env.local` (server-side only — never exposed to the browser):

```
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=openrouter/free
```

Get a free key at https://openrouter.ai/keys (no card required).
`openrouter/free` is OpenRouter's auto-router alias that picks a current
zero-cost model for you — convenient, but the specific free-tier lineup on
OpenRouter rotates weekly as providers add/remove models, and free-tier
requests are rate-limited (roughly 20/min, 50–1000/day depending on account
history). If you want a fixed model instead of the auto-router, swap in any
current `:free`-suffixed model ID from https://openrouter.ai/models
(filter by price). Without this env var set, the toggle just shows a small
"not configured" note and the rest of the plan works exactly the same.

## Notes / where to extend

- The daily focus rotation is deterministic by day-of-year (filtered to what
  your equipment supports, weighted toward your goal tracks); override it
  per-session from the pill selector on the Training page.
- Exercise progression tables live in `src/lib/trainingData.ts` — extend them
  with more stages or new skills there. Equipment gating for each track lives
  in `REQUIRED_EQUIPMENT` in `src/lib/trainingGenerator.ts`.
- The scroll-snap picker (age/height/weight) is `src/components/ScrollPicker.tsx`;
  the segmented chip selector used for skill stages is
  `src/components/SegmentedControl.tsx`. Both are generic and reusable.
- The skill radar chart's axis-to-level mapping uses `STAGE_ORDER` from
  `src/lib/stageOrder.ts` (shared with the difficulty wheel) — add a skill
  there and to `AXES` in `src/components/SkillRadarChart.tsx` to plot it.
- Weighted-exercise fallbacks (used when `equipment.weights` is off) live
  alongside their weighted counterparts in `src/lib/trainingData.ts` — search
  for `equipment.weights ?` to find and extend them. Resistance-band bonus
  exercises are separate — `src/lib/bandBonus.ts` — appended to a track's
  primary exercise list rather than swapped in, and only while the relevant
  skill is still in an early stage.
- The plan generator's day selection (`isTrainingDay` in
  `src/lib/planGenerator.ts`) uses your exact chosen weekdays
  (`body.trainingDaysOfWeek`, a `WeekdayPicker` in onboarding) when set, and
  falls back to spreading a plain day-count evenly across the week for
  older accounts that predate that field.
- XP curve and rank titles are in `src/lib/xp.ts`.
- Weekly missions are (re)generated in `src/lib/missions.ts`; add new mission
  kinds by extending the `Mission["kind"]` union and `bumpMissions`.
- More reminder punch-lines go in `REMINDER_LINES` in
  `src/lib/reminderMessages.ts` — it avoids repeating the last one shown.
- The mutual-friend and ping data layer is in `src/lib/store.ts`
  (`addFriend`, `listenFriends`, `sendPing`, `listenPings`); the UI is
  `src/components/FriendsPanel.tsx` and `src/components/PingsListener.tsx`.
- To regenerate the app icons, see the inline Python/PIL script used to build
  `public/icons/*.png` (simple bar-and-figure glyph on a rounded dark square).
- Warm-up drills and their area tags live in `MOBILITY_POOL` in
  `src/lib/warmupFinisher.ts`, matched against each focus track's priority
  areas in `FOCUS_AREAS`; finisher pools and their date-seeded daily picks
  are in the same file. Session structure (warm-up → main → accessory →
  finisher) is assembled in `buildSets` in `src/lib/trainingGenerator.ts`.
  To add a new mobility drill, give it an `areas` tag list with the most
  defining area first (that's what primary-area matching uses); to give a
  focus track a new priority area, add it to its entry in `FOCUS_AREAS`.
- The per-exercise timer's parsing (set count, timed-vs-rep-based, target
  seconds) and the −/+ adjustment logic are both in
  `src/lib/exerciseTiming.ts` — it's regex-based against the existing
  `detail` string formats, so keep new exercise entries in a similar shape
  ("N x M reps", "N x max hold", "N x Xs", "N min, ...") if you want them to
  drive the timer correctly.
- The difficulty wheel's exercise pools come straight from the same stage
  tables as everything else — `src/lib/wheelPool.ts`'s `wheelPoolWeighted`
  combines every stage's exercises (weighted toward your chosen difficulty)
  for the casino wheel; the simpler single-stage `wheelPool` function is
  still there if you want it elsewhere. Extending a skill's table
  automatically extends its wheel pool too. Bonus/malus modifiers are in
  `src/lib/wheelModifiers.ts` — add a new type to `MODIFIER_TYPES` with a
  weight (higher = more common), its own `quantities` list, a case in
  `applyModifier`, and (if it should affect XP) a case in
  `modifierXpMultiplier` or `modifierFlatXpBonus`. The two reels' cycling
  visuals (`TYPE_LABELS`/`ALL_QUANTITY_LABELS`) update automatically since
  they're derived from `MODIFIER_TYPES` rather than hardcoded. The reveal
  timing (type → quantity → wheel) is three constants at the top of
  `src/app/wheel/page.tsx` (`TYPE_SPIN_MS`, `QTY_SPIN_MS`,
  `WHEEL_REVEAL_DELAY_MS`) — the wheel's own CSS spin duration is derived
  from their sum, so it always finishes exactly when the schedule says to
  reveal it.
- Streak-freeze logic (rest days don't break a streak) and celebration
  event resolution are both in `resolveStreak` in
  `src/lib/sessionComplete.ts`. Celebration animations are pure CSS
  keyframes defined in `src/app/globals.css` (`pop-in`, `flame-pulse`,
  `thaw`, `gentle-shake`, `confetti-fall`, `reel-scroll`, `golden-glow`)
  and rendered by `src/components/CelebrationOverlay.tsx` and
  `src/components/ModifierReel.tsx`.
- Per-exercise AI tips are cached in component state per exercise
  (`src/components/ExerciseTipButton.tsx`) so navigating away and back
  re-fetches, but repeat taps within one view don't. The prompt lives in
  `src/app/api/exercise-tip/route.ts` and follows the same JSON-hardening
  and always-log approach as `/api/plan-coach`.
- To add a description or recategorize a skill for `/skills`, edit
  `src/lib/skillDescriptions.ts` and `src/lib/skillCategories.ts`
  respectively — both are checked at build time against `StagedSkillKey`
  (`Record<StagedSkillKey, string>` for descriptions), so a missing skill
  in the description map is a compile error, though categories currently
  aren't type-enforced to sum to all 50 (there's a one-off Python
  cross-check used during development, not a build step — worth re-running
  if you add a 51st skill).
- The "too hard for your level" threshold (`STRETCH_MARGIN` in
  `src/lib/levelPath.ts`) is a flat 6-level margin applied uniformly; make
  it configurable per-chapter if some tiers should be more/less forgiving.
- Any new code that needs a user's level should call
  `effectiveLevel(userDoc.xp, userDoc.skills, userDoc.skillMastery)` or
  `effectiveXpProgress(...)` from `src/lib/levelPath.ts` — never
  `levelFromXp`/`xpProgress` from `src/lib/xp.ts` directly against
  `userDoc.xp` alone, or it'll silently ignore the skill floor and can show
  a lower level than the trophy road says is already earned.
- The dashboard's quick-action grid and stat row are plain arrays of
  `{ href, icon, label }` in `src/app/dashboard/page.tsx` — add a tile by
  adding an entry, no layout changes needed for up to a few more.
- The mastery gate's margins (`MASTERY_LEVEL_MARGIN` /
  `MASTERY_FLOOR_DISCOUNT` in `src/lib/levelPath.ts`, currently 15/5/0 for
  mastery 3/4/5) are a flat offset from a node's road level, same for every
  skill — make them per-chapter or per-skill if some should be more/less
  forgiving. `levelForSkillStage` approximates a road level for stages that
  aren't themselves exact `LEVEL_PATH` nodes (interpolating from the
  nearest tracked milestone at or above that difficulty) — used to gate
  mastery on stages the road doesn't explicitly list.
- The landing page's demo skill list (`DEMO_SKILLS` in
  `LandingWheelDemo.tsx`) is a hand-picked 12 out of the full 50 — add or
  swap entries there for different variety. Its mock progress data
  (`MOCK_SKILLS`/`MOCK_LEVEL`/`MOCK_MILESTONES` in
  `LandingProgressPreview.tsx`) is hardcoded and intentionally static —
  it's a marketing preview, not a simulation, so it never needs to match
  any real leveling math.
- The 3-2-1 countdown length (`COUNTDOWN_FROM` in `ExerciseTimer.tsx`,
  currently 3) and
  the sound vocabulary itself (`src/lib/sound.ts`) are both small and
  self-contained if you want to change the count, add a new event sound, or
  swap the actual tones/pitches used.
- The swipe gesture's sensitivity (`SWIPE_THRESHOLD` / `SWIPE_MAX` in
  `src/components/ExerciseRow.tsx`, currently 55px / 90px) and the
  axis-lock decision (the `8px` movement / `1.3` ratio in `onPointerMove`
  that decides "this drag is horizontal, not a page scroll") are both
  tunable if the gesture feels too sensitive or not sensitive enough on a
  given device.
- To add or change a placement-quiz question, edit `DIAGNOSTIC_QUESTIONS`
  in `src/lib/diagnosticQuestions.ts` — each entry is just `{ id, text,
  skill, stage }`; its difficulty is computed automatically from the
  trophy road (`levelForSkillStage`), not set by hand, so a new question
  slots into the bisection at the right point without any extra work. The
  mastery a "yes" records (`QUIZ_MASTERY`, currently 4), the convergence
  window that decides when to stop (`CONVERGENCE_WINDOW`, currently 8
  levels — smaller means more questions but a tighter final bracket), and
  the safety cap on total questions (`MAX_QUESTIONS`, currently 12) are all
  adjustable there too. Same cross-check discipline as everywhere else in
  the skill system applies: a typo'd stage name won't be caught by
  TypeScript (the field is a plain string), so re-run a check like the ones
  used elsewhere in this codebase against `STAGE_ORDER` if you add
  questions.
- The exercise-hierarchy reverse index (`src/lib/exerciseHierarchy.ts`) is
  built once, lazily, on first use, and cached at module scope for the rest
  of the session — rebuilding it (e.g. after a hot reload picks up new
  exercise entries) means reloading the page. If you add a new stage-table
  exercise, it's picked up automatically next time the index builds; no
  separate registration step. To add a 51st skill's hierarchy, add it to
  `CORE_SKILLS`/`ADVANCED_SKILLS` there and it flattens automatically. To
  extend the hand-ordered Pull Strength / Push Strength hierarchies, edit
  `pullStrengthHierarchy`/`pushStrengthHierarchy` directly — unlike the
  skill hierarchies, these aren't derived from a stage table, so ordering
  is by hand and worth double-checking stays easy-to-hard when you touch
  it. `SessionView`'s three pieces of local overlay state —
  `individualDelta`, `sessionLevel`, and `individualOverrides` — are all
  kept separate from the `session` prop itself rather than mutating it, the
  same pattern the existing `done`/`openTimers` state already used; the
  actual training-generator output is never touched. `FocusTrainingMode`
  keeps its own equivalent (`overrides: Record<number, Exercise>`, keyed by
  step index) for exactly the same reason, powering both "I'm tired" and
  the effective exercise shown at each step. `HIERARCHY_EXEMPT_SETS` (the
  Warm-Up/Final Hits exemption) lives in `exerciseHierarchy.ts` itself now,
  not duplicated per-component, so `SessionView` and `FocusTrainingMode`
  can't drift into disagreeing about which set titles are exempt.
- To show a toast from anywhere, `const toast = useToast()` then
  `toast.error("...")` (or `.info`/`.success`/`.warning`) — no prop
  drilling, since `ToastProvider` sits at the very top of `layout.tsx`. Per
  the durations in `ToastContext.tsx`, keep messages short enough to read
  in 3-4 seconds for info/success, since that's how long they're on screen.
  Anything genuinely fire-and-forget in the background (a best-effort sync
  the user didn't directly trigger) probably shouldn't be a toast at all —
  see the "deliberately still inline" and "not migrated, on purpose"
  sections above for where that line was actually drawn in this codebase.
