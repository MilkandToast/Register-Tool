# Sign-up and sign-in walkthroughs

Training videos and step-by-step screenshots for interns and classroom
learners, recorded on a phone-size screen with captions and a highlight
around each button or box.

| Walkthrough | Shows |
| --- | --- |
| 1-intern-sign-up | Workplace intern creates an account (MAN number, region, work email; a Gmail address is refused) |
| 2-intern-log-in-and-sign | Intern logs in and marks themselves present for the day |
| 3-learner-sign-up | Classroom learner creates an account and waits for approval |
| 4-learner-log-in-and-sign | Learner logs in and signs the open register with the classroom code |

The people in the recordings (Thandi Mokoena, Lerato Khumalo) are made up.
The app runs against `mock-supabase.mjs`, a small stand-in for Supabase, so
recording never touches the real database. Between walkthroughs 3 and 4 the
script plays the administrator (approves Lerato into System Support) and the
facilitator (opens today's register with code 4729).

## Re-record after the screens change

```bash
npm ci
npx playwright install chromium        # once per computer
node walkthroughs/mock-supabase.mjs &   # stand-in Supabase on port 54329
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=walkthrough-key \
  sh -c 'npx next build && npx next start -p 3000' &
node walkthroughs/record.mjs            # writes walkthroughs/output/
```

Each walkthrough gets a folder with an `.mp4` video and numbered `.png`
screenshots. `ffmpeg` must be installed for the MP4. Set
`WALKTHROUGH_PACE=0.2` for a quick test run (default 1.5 is reading speed).
If a caption or label in the app changes, update the matching line in
`record.mjs`.
