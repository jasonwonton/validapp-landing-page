# Smartest School on the web

The public entry is https://validapp.lol/quiz/. A challenge link is
https://validapp.lol/quiz/c/<uuid>, a small server page with a picture that
sends people to /quiz/?c=<uuid>. Older ?c= links keep working. A challenge
starts the same five questions against the sender's recorded answers. It is
for bragging: it never changes a rating or a school score. The link contains
no name, school, login credential or client-supplied score.

## The weekly school score

A school's score is the best live game this week from each of its five best
students, added up. The server owns every number. The page asks for it in
four places, and each one falls back when the server is older or weekly
scores are off:

- Home (member): GET /standing. Play never waits for it. Fallback: Your Elo.
- Live result (member): GET /standing?match=. The title, scores and buttons
  draw at once and the card's space is reserved. Fallback: the Elo card.
- Rep my school (guest): GET /guest-standing?school=, with the guest header.
  Its place includes the guest's best game, so where that one counts the page
  says what it would do and Join Valid to make it count. Fallback: the
  school's name.
- Rankings: weekly=true. An answer without `weekly` draws the Elo board.

The rank card is the hero of a live result. The card opens Rankings on the
board it describes. Its share button makes the school picture from the
numbers already on screen. A member with a hidden school gets no claim about
the school. A rank picture may name other schools, never another student.

## Your own school

Home offers a choice when `my_school` comes with GET /standing or the rating.
Other schools is the game as it was. My school shows the three places around
you from GET /rankings?scope=school, read once, on the first tap. Its Play asks
for a classmate's last game (school-quiz-classmate-v1) and is there only with
`can_play: true`. The answer is `mode: classmate`: both faces, both ratings, and
an Elo change for you alone. A player who read that classmates can play their
last game says so when they join (school-quiz-open-v1). `locked` shows how to
open Classmates and asks for nothing. Without `my_school` home is as before.

The page remembers what home was told, for this member only, so that it opens
as it will stay. The first time, the middle waits up to 1.2 seconds.

## Challenges

A member's start reads who sent the challenge and asks Can you beat {name}? It
never says the score: scores show only where they are compared. A failed or
slow read, and a maker the server doesn't name, ask Can you beat me? A guest
reads nothing and never sees a name. Your challenge lists who played your link.
It opens from the home line, or from an alert at /app/?quiz=results&c=<uuid>. An alert
may replace an open quiz, but never a question on the clock. Sharing from
this list sends the same link again. Without `link` in the answer the page
shares the older ?c= form.

Only a tap on Challenge a friend, Send yours back or Copy link creates the
replay. For a guest the first two open the share sheet of the device. Copy
link copies the URL even if sharing is supported. Cancel leaves the clipboard
alone. Without native sharing, copy the URL alone. If both APIs are
unavailable, select the link for manual copying.

A member picks chats in the sheet For You uses, with the row of apps under
them. Chats get the link alone. Home sends the best game of the week from
POST /best. When there is none, or the server is older, a game is played first
and the sheet opens after it.

GET /scores reads a challenge for a member. An older server answers 404 and
the page asks for the rating instead. Rematch shows only for a player the
server gave a user id and who has a chat with you among your 100 newest. Asked from a group, it goes
to that group. A rematch is five questions alone (school-quiz-solo-v1): no
opponent, no Elo. It ends with that chat picked in the sheet. Nothing is sent
until Send.

With `group: true` the start says that everyone with the link will see your
score, and join sends school-quiz-scores-v1. Only a player who read that line
is in another player's list. The score to beat is the best one, and the
others' faces stand over it. From three players on, a finished challenge is a
list. It has your game at once and is read one time more. A link you already
played opens its scores, because only a first game counts. A player without a
name is Someone, with the game's own picture and no Rematch. A named player
without a photo is a circle with an initial.

With `faces: true` a friend's challenge shows both photos from the start to
the result, when the friend has a name. Otherwise your crest stands there.

A result may bring its own words: `words.headline` (40 characters) stands in for
the headline, `words.share` (90) for the text sent with the link, and
`words.button` (24) for the label Challenge a friend, never for what it does.
Each is optional. One that is empty, too long, more than a line or not text is
left out, and the page uses its own.

A challenge link in a chat is a card. With two to four `rows` it shows their
scores where the picture was. It asks the server what to say, once,
and once more after the quiz it opened is closed. It is one height while it
loads, when it fails and when the link is gone.

## Tiles

A result, a link and a list entry can carry `tiles`: five entries, tenths of a
second for a right answer and null for a wrong one. quiz/tiles.js draws them
on the result, on a chat card and in the text of a link. Anything else than
five such entries draws the screen without them. Screen readers get the line
under them instead.

quiz/challenge-story.js draws the same tiles as a picture. Snapchat, Instagram
and TikTok get it with the text and the link of this challenge when the
browser can share files, and the text and link alone when it can't. It never
holds a name, and holds a school only once an answer showed that this member
doesn't hide it.

## Practice round

quiz/practice.js runs one round in the browser from quiz/instant.json. It is
downloaded only after a live start is refused with 429 or 503, or cannot
reach the server, and one retry has failed. The one-minute limit skips the
retry. It answers with the server's own snapshot shapes, so game.js draws it
unchanged. It is labelled, never sent, never rated and cannot be shared. A
challenge never becomes practice: it retries twice, then offers Try again.

## Counting

POST /count sends one word, the surface and whether a challenge link was
open. It carries no identity, uses keepalive and ignores every error: open,
link_open, join_tap, account, card_share, link_share, practice_start,
practice_finish.

## Guest identity and sign-up

The guest credential is 32 random bytes in browser storage. It is sent only
to guest play, guest standings and the signed-in signup claim. Completing registration in the
same tab transfers unexpired guest Elo once, including losses. Existing accounts
keep their own ratings. The current rating counts after a transfer, without creating a historical interschool result. A school hint can prefill
the signup picker when the directory confirms the same school. The account
school always wins. The destination after sign-in is My school. Regular
Inbox players see Rankings directly. The classmate list honors the Valid
unlock decision and uses the existing profile viewer.

On an iPhone or iPad that can run the app (iOS 18.2 or later) Join Valid goes to
the App Store page, which shows Open when Valid is installed. A guest rating stays
in the browser there, so the page never says it will be kept or counted.
Everyone else signs up on the web, as above.

A guest never reads that a game counts for a rating or a school before they
join. No screen of theirs shows an Elo.

A guest's result with `join_first: true` leads with Join Valid. Challenge a
friend and Play again stand side by side under it. Without the field a live
result keeps Rep my school, and a challenge offers Play 1v1. A guest never asks
for the list of scores.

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

Rankings request average=true, window=all and weekly=true. A weekly answer
shows points, open spots, last week's place and Top 5 count under the fifth
counting player. When Classmates is locked, My school holds only your own
row, which you can still share. An older answer ranks schools by the mean of
current students' personal Elo. Display its server minimum on empty boards.
SCHOOL_QUIZ_AVERAGE_MIN_PLAYERS=0 restores the interschool standings. Keep
individual profiles within My school.

For a legacy counted match, show personal Elo and the 50-mile school position in
separate rows. The rank opens the nearby board. Hide it for guests, replays,
simulations, same-school matches and schools that have yet to qualify. Use a
stable two-letter crest when the school logo is missing. School Story images
use the local crest so third-party logos cannot break PNG export.

## Copy for Jason

- Smartest School · Valid / Smartest School / NEW / Which school is the smartest? / Represent your school in Trivia!
- {school} is #{rank} this week / Take the first spot for {school} / {n} played your challenge / Someone played your challenge / Your Elo {rating} / 5 questions · 10 seconds each / Play 1v1 / Rankings / Other schools / My school / Classmates can play your last game. / {name}’s last game / Close
- Can you beat {name}? / Can you beat me? / {name} will see your score. / They’ll see your score. / Everyone with the link will see your score. / Play
- Finding a rival… / Cancel / VS / Rival answered / You / Rival / Boy / Girl / Non-binary / {gender} · {6th–12th} / Friend / {topic} · {n} of 5 / {score} – {score} / 0:10 through 0:00 / Mystery flag / Flag {n}
- Answer locked / +{points} pts / 100 base + {bonus} speed / Time’s up · {answer} / Incorrect · {answer}
- {rating} Elo / +{n} Elo / −{n} Elo / 0 Elo / {before} → {after} / Your Elo / {n} of 5 correct
- You won! 🎉 / So close / You lost / Draw / Faster by {n} ms on correct answers / Slower by {n} ms on correct answers / Elo {rating} ({change}) / Unranked / Challenge a friend / Copy link / Play again / Rep my school
- #{rank} / {school} / High schools within 50 mi / Middle schools within 50 mi / High schools in your state / Middle schools in your state / Up from #{rank}. You added {n}. / You added {n}. / Your best this week is {score}. / {n} points behind {school} / Top of the board / {n} spots open. Bring a friend. / Take the first spot / Share school rank / Rating {rating} ({change})
- You beat {name}! / {name} still has it / You beat it! / Still standing / Dead even / Challenges are for bragging. Live games count for your school. / Send yours back / Rematch
- {n} of 5 in {seconds} seconds / {n} of 5 / {seconds}s / 🟩🟩⬛🟩🟩 Can you beat me?
- Set your score, then send it. / Set your score, then send it to {name}. / Trivia / Play now / See scores
- Practice round / Live games are full. / Couldn’t connect. / Play a quick practice round. / Play / Computer / Practice doesn’t count for your school. / Try a live game / Practice again
- Lots of players. Retrying… / Live games are full. / Try again in a minute. / Try again / Cancel
- Your challenge / {n} played / {n} couldn’t beat you / Your score: {score} / Someone / Beat you / You won / Tied / Loading…
- Your school / Find your school / School, city or ZIP / No schools found / Search unavailable / Your {score} puts {school} at #{rank} / Your {score} helps {school} / {school} is #{rank} this week / Join Valid to make it count. / Join Valid to play for your school. / Join Valid / Change school
- My school / Within 50 mi / State / #{rank} this week / You’re #{rank} this week / Last week #{rank} / New week in {n} days / New week tonight / Points / {n} spots open / Top 5 count / Live games count for your school. / You / {rating} Elo / #{rank} / #{before} → #{after} / 1 game / {n} games / {percent}% correct / Unlock Classmates to see your school’s players. / Classmates / Take the first spot / No games yet this week / Play a ranked match to get on your school’s board. / No schools ranked nearby yet / No schools ranked in your state yet / Average Elo / Schools rank by average Elo once 1 student plays. / Schools rank by average Elo once {n} students play. / Share school rank
- Can you beat me in Smartest School? / Link copied! / Challenge link / Game link / Couldn’t share. Try again.
- Loading rankings… / Share my rank / Share rank / Share image / Save image / Back / Back to rankings / Save the image to share it. / Couldn’t create image. Try again.
- Smartest School / I’m ranked / We’re ranked / #{rank} / at {school} / in 1v1 trivia / within 50 miles / in the state / High schools within 50 miles / Middle schools within 50 miles / High schools in the state / Middle schools in the state / This week / {rating} Elo / validapp.lol/quiz
- I’m #{rank} at {school} · {rating} Elo / {school} is #{rank} [within 50 miles or in the state] · {rating} Elo / … · {score} points this week
- Match in progress / Resume match / Quiz unavailable / Join a school to play / Couldn’t connect / New match / Try again / Could not open Smartest School.

Questions, answer options, school names, first names, dynamic badges and
numeric scores come from the API. Signed-in matches prefer an eligible classmate first, then
another school immediately. There is one two-second deadline for both.
Classmate matches show first names and photos only when both have access.
Others see school labels. Interschool matches show school and permitted
gender and grade. All live matches contribute to a single personal Elo per
player, including separate guest ratings, which a guest never sees. Eligible CPU games use the same personal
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
show the viewer's signed change and original and updated ratings. Guests see
no rating. With older responses or the switch off,
retain the existing result summary. Unranked games have no Elo movement.


The start screen never delays Play. For a guest nothing is read. A late
response cannot update a later screen. A failed lookup leaves the line empty.

The last three seconds turn the time bar red with a gentle pulse. Each reveal
gives one short vibration where the browser and the app's haptics setting
allow it. A rank that improved counts up once. Reduced motion stops the
pulse and the count. There is no sound.
