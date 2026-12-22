# Smartest School on the web

The public entry is https://validapp.lol/quiz/. The link with ?c=<uuid> starts
the same five questions against the sender’s recorded answers and is unranked.
It does not open a live room. A seven-day challenge contains no name, school,
login credential or client-supplied score. The public challenge contains only a score and link. Share my rank and Share school rank preview a 1080 × 1920 PNG with
the selected comparison group, school name, rank and Elo. Personal cards
omit the student’s identity and game count. File sharing opens the system
menu. Save image downloads the card. Copy link uses the general play URL.

Guest results lead with Rep my school.
School selection and registration are optional. Only future eligible matches
affect school standings. Signed-in results lead with Challenge a friend.
The link icon beside the challenge copies its URL. Only a tap on Challenge a friend
or Copy link creates the replay. The first action opens the share sheet.
The second copies the URL even if sharing is supported. Cancel leaves the clipboard alone. Without native
sharing, copy the URL alone. If both APIs are unavailable, select the link
for manual copying. Play again starts an unrelated match.

The guest credential is 32 random bytes in browser storage. It is sent only
to guest play and the signed-in signup claim. Completing registration in the
same tab transfers unexpired guest Elo once, including losses. Existing accounts
keep their own ratings. The current rating counts after a transfer, without creating a historical interschool result. A school hint can prefill
the signup picker when the directory confirms the same school. The account
school always wins. The destination after sign-in is My school. Regular
Inbox players see Rankings directly. The classmate list honors the Valid
unlock decision and uses the existing profile viewer.

## Release and rollback

1. Review copy below and the [draft questions](https://github.com/jasonwonton/six7/blob/codex/school-quiz-live/app/services/school_quiz/v1.csv). Coordinate with [backend PR 2435](https://github.com/jasonwonton/six7/pull/2435).
2. Keep the master flag off until both migrations and APIs are available.
   Build the web release through the normal release branch, including the
   new quiz directory in dist. This PR targets the parity integration branch.
   It does not edit a deployed bundle.
3. The public /quiz/ document forwards only a friend challenge ID to
   /app/quiz/, which receives the existing PWA headers. The redirect page
   never runs the game, asks for credentials or calls the API. The service
   worker must pass the guest page through to the network. Confirm CSP,
   framing, cache headers and MIME types on the real edge. Keep the existing
   /api/v1 upstream for both player types, rankings, flags and schools.
4. With the approved pilot running, test a new browser, sign-in, an installed
   PWA, two real accounts, one bot, expiry, long text, rotation and reconnect
   before broadening it. To stop play and hide the tile, disable
   SCHOOL_QUIZ_ENABLED. Use the normal previous web release to remove the
   guest landing page. Keep old static release directories.
5. SCHOOL_QUIZ_GAMES_ROW defaults off. Enable it only for review accounts
   before a paired rollout. When on, replace just Hand Ninja and keep any
   other selected games reachable. Turning it off restores the original row.
   Admin → Feature flags → Games sets its position, badge, custom approved
   artwork filename, fallback icon and featured ring. Smartest School is featured first by default. If testing the ring later,
   keep the same games and order in both variants.
   No new paid calls. Static assets use the existing web origin.

Within 50 mi and State request average=true and window=all. Rank schools by
the mean of current students’ personal Elo after one student completes one
ranked game. Display the server minimum on empty boards. Omit counts and
accuracy. An older response or SCHOOL_QUIZ_AVERAGE_MIN_PLAYERS=0 restores
the interschool standings. Keep individual profiles within My school.

For a legacy counted match, show personal Elo and the 50-mile school position in
separate rows. The rank opens the nearby board. Hide it for guests, replays,
simulations, same-school matches and schools that have yet to qualify. Use a
stable two-letter crest when the school logo is missing. School Story images
use the local crest so third-party logos cannot break PNG export.

## Copy for Jason

- Smartest School · Valid / Smartest School / NEW / Which school is the smartest? / Represent your school in Trivia!
- Your Elo {rating} / Guest Elo {rating} / Beat my score / 5 questions · 10 seconds each / Play 1v1 / Rankings / Close
- Finding a rival… / Cancel / VS / Rival answered / You / Rival / Boy / Girl / Non-binary / {gender} · {6th–12th} / Friend / {topic} · {n} of 5 / {score} – {score} / 0:10 through 0:00 / Mystery flag / Flag {n}
- Answer locked / +{points} pts / 100 base + {bonus} speed / Time’s up · {answer} / Incorrect · {answer}
- {rating} Elo / +{n} Elo / −{n} Elo / 0 Elo / {before} → {after} / Your Elo / Guest Elo / {n} of 5 correct
- You won! 🎉 / Draw / You lost / Faster by {n} ms on correct answers / Slower by {n} ms on correct answers / {n} of 5 correct · {rating} / Guest Elo {rating} ({change}) / Elo {rating} ({change}) / Unranked / Challenge a friend / Copy link / Play again / Rep my school
- Your school / Find your school / School, city or ZIP / No schools found / Search unavailable / Keep your {rating} Elo when you sign up. / Future matches can raise your school’s rank. / Open Valid / Change school
- My school / Within 50 mi / State / You / {rating} Elo / #{rank} / #{before} → #{after} / 1 game / {n} games / {percent}% correct / Unlock Classmates to see your school’s players. / Classmates / Take the first spot / Play a ranked match to get on your school’s board. / No schools ranked nearby yet / No schools ranked in your state yet / Average Elo / Schools rank by average Elo once 1 student plays. / Schools rank by average Elo once {n} students play. / Share school rank
- I got {score} in Smartest School 🧠 Think you can beat me? / Link copied! / Challenge link / Game link / Couldn’t share. Try again.
- Loading rankings… / Share my rank / Share rank / Share image / Save image / Back to rankings / Save the image to share it. / Couldn’t create image. Try again.
- Smartest School / I’m ranked / We’re ranked / #{rank} / at {school} / in 1v1 trivia / within 50 miles / in the state / {rating} Elo / validapp.lol/quiz
- I’m #{rank} at {school} · {rating} Elo / {school} is #{rank} [within 50 miles or in the state] · {rating} Elo
- Match in progress / Resume match / Quiz unavailable / Join a school to play / Couldn’t connect / New match / Try again / Could not open Smartest School.

Questions, answer options, school names, first names, dynamic badges and
numeric scores come from the API. Signed-in matches prefer an eligible classmate first, then
another school immediately. There is one two-second deadline for both.
Classmate matches show first names and photos only when both have access.
Others see school labels. Interschool matches show school and permitted
gender and grade. All live matches contribute to a single personal Elo per
player, including separate guest ratings. Eligible CPU games use the same personal
rating. Join sends the school-quiz-cpu-elo-v1 capability. The server confirms
eligibility with starting_rating. SCHOOL_QUIZ_STARTER_BOT defaults on, requires
SCHOOL_QUIZ_MATCHUP for CPU Elo, and restores unranked games when off.
Treat 1200 as an estimate. Shared replays remain unranked. Each eligible player’s personal Elo counts once on the average boards. Turn off
SCHOOL_QUIZ_CLASSMATES to restore cross-school-only matches. A simulated
match gets a stable generated gender and grade and one nearby school or,
without an eligible campus, a fictional school from Pinecrest, Cedar Ridge,
Oak Glen and Summit Valley with a Middle or High suffix. No student account
is created. Show the school, “Rival” and the fixed rating. Only live players may show student details. Real guests and replay
opponents stay anonymous. Nearby and State show only schools with no time
filters. My school opens Valid's existing profile viewer. Turning off
SCHOOL_QUIZ_PROFILES removes demographic details and classmate photos.


SCHOOL_QUIZ_MATCHUP controls a shared second for the matchup before
question one in live games and simulations. A waiting player may see less
due to network latency. Friend challenges skip the intro. The checkmark
appears when a rival commits. A live player still choosing checks status
every 1.5 seconds until the rival locks. Simulations and recorded challenges
use a local timer. Both picks appear only after both answers lock or time
expires. Keep the two markers separate on shared answers. Display each
available award including zero next to the running score. The speed bonus
is included in the award. With the flag off, a new game uses the original timing and omits
the indicator and pick labels. Older API responses work unchanged.


Keep the question clock running through answer submission and while waiting
for the rival. Later snapshots may shorten the displayed deadline. The
server fixes the speed bonus when it records the answer. Reveal ends the
countdown, and the next question gets a fresh clock. The display requires no
extra requests. The existing game switch and static bundle rollback apply.


When SCHOOL_QUIZ_MATCHUP is on, show personal Elo on the matchup,
question and reveal for live games. Keep the rating separate from the
current score. Signed-in rivals require an eligible card. On a rated result
show the viewer's signed change and original and updated ratings, with a
guest label when appropriate. With older responses or the switch off,
retain the existing result summary. Unranked games have no Elo movement.


The start screen fetches only the current player's Elo without delaying
Play. An expired or new guest starts at 1200. An initial lookup does not
persist a guest identity. Friend challenges skip the read. A late response
cannot update a later screen. With SCHOOL_QUIZ_MATCHUP off, an old API or
a failed lookup the number stays hidden.
