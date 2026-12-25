# Everything it can do

## First: what are they making?

Ask this before anything else: **“Video challenge or game?”**

- **Video challenge**: they film themselves doing it, and post it. There’s something to try, and it ends: `"kind": "video"`.
- **Game**: people play to win. Only then ask: **“Alone or with a friend?”** With a friend is `"players": 2`.

Don’t ask if they already said it. Somebody who only wants a look, like sunglasses or a beach behind them, just gets it: no question, no score. “Multiplayer” is a game with a friend. Face, hands, sound or taps is yours to pick from the idea.

## How to read this

Not all of it. Find a name in the lists, then read only its part: `sed -n '/^### NAME:/,/^###* /p' everything.md`. The rules have names too. Each thing has the smallest one that works, whole, but for its `"title"` and `"how"`: write those first in the .json. `everything/NAME/` is a bigger one, made to look good.

**From an idea to a finished one**, step by step, in `recipes.md`: look (something to wear), scene (somewhere else), mood (a feeling), film (a challenge to film), catch (catch it, but not everything), tug (tug of war), last (last one standing), avoid (get out of the way), stack (build a tower), reaction (be quick), memory (remember it), run (a race), quiz (questions)
**The rules, to look up**: good (what makes it good), limits (every limit in one place), rank (what it's won by), names (names that are taken), clocks (which time is the same for both), harder (getting harder), to-friend (what you can send a friend), asks (what a moment and an end can ask), counting (what gives a point, and what takes one), game-js (what works in game.js), pen (drawing anything else)
**When it goes wrong**: reading (how to read what check says), nothing (nothing shows), never (it never goes off), always (it goes off all the time), slow (it's too slow), phones (it's different on the two phones), odd (it looks wrong), scoring (the points are wrong), running (the check itself won't run), say-effect (what it says about effect.json), say-shader (what it says about effect.glsl), say-camera (what it says about how it looks and plays), say-game (what it says about game.json), say-code (what it says about game.js), say-play (what it says about how a tap game plays)

**Finished ones to start from**: laugh (a video challenge), munch (a game), moonrace (a game with a friend), beach (a look)
**Your face**: fire (open your mouth), smile (smile), brows (raise your eyebrows), blink (shut your eyes), wink (wink), gaze (move your eyes), sky (look up, look down), kiss (blow a kiss), stickers (wear something), paint (paint your face), open (count it), copy (copy the face)
**Your head**: turn (look left and right), nod (nod), tilt (tilt your head), near (come closer), place (move your head around), gone (leave the picture), dots (find every spot), numbers (see every number)
**Your hands**: magic (hold up a hand), fingerpaint (point with a finger), fingers (count fingers), sign (hand signs), thumbs (thumbs up), pinch (pinch), fist (make a fist), hands (use two hands), sixseven (one hand higher), frost (wipe it away), both (two things at once)
**Your arms**: arms (put your arms up), wings (arms out like wings), bones (follow your arms)
**Your legs**: lava (the floor is lava), charge (squat to charge up), flamingo (stand on one leg)
**Two faces on one phone**: hats (two faces, one phone), glare (stare each other down), share (a game on one phone)
**The phone itself**: globe (shake and tip your phone)
**Sound**: hears (how it hears), shout (shout), sing (sing high and low), clap (clap), loud (dance to music), noises (make a noise)
**Tapping**: tap (tap anywhere), photo (take a photo), pick (pick one for me)
**Tap games**: tap-tap (tap something), tap-hold (hold and let go), tap-drag (drag it around), tap-swipe (swipe), tap-people (a person who moves), tap-jump (run, jump and land), tap-course (things in your way), tap-world (a world to fly through), tap-pancakes (time and points), tap-pictures (emoji and your drawings), tap-shapes (draw it with shapes), tap-juice (make it feel good), tap-sounds (play a tune), tap-race (a race from a list), tap-questions (a quiz from a list), tap-quizlook (make the quiz yours), tap-friend (one line for a friend), tap-together (both of you on one screen), tap-send (throw one at your friend)
**Tap games that see you**: tap-faces (make the face it asks for), tap-mouth (your face works here too), tap-hat (stack hats on your head), tap-hands (your hands work here too), tap-wink (wink to splash), tap-torch (aim with your eyes), tap-near (lean in and out), tap-tilt (steer with your head), tap-selfie (your face on your player), tap-fingers (answer with your fingers), tap-pinch (pick it up), tap-thumbs (thumbs up for yes), tap-arms (strike the pose), tap-legs (jump, squat, one leg up), tap-twins (the same face, together), tap-marble (tip the phone), tap-loud (your voice works here too), tap-sing (sing to steer), tap-clap (clap on the beat)
**Things that fly**: falling (catch it in your mouth), munch (snack attack), fountain (grab it), swat (hit it), dodge (dodge it), eggs (don’t drop it), pile (stack it up), mouthful (shoot things out), lasers (shoot at things), pop (tap to pop), shape (draw your own)
**Points and time**: streak (get a streak), timer (race the clock), fastest (be the fastest), longest (last the longest), straight (end it your way), ending (a big finish), record (beat your best), challenge (a challenge to film), laugh (don’t laugh), unranked (just for fun), teach (show them how)
**With a friend**: two (make it for two), friend (one line makes it for two), ahead (tug of war), race (a race), moonrace (race to the moon), stare (last one standing), steal (cover their picture), splat (hit your friend)
**Words and pictures**: words (big words), stamps (put a picture anywhere), pattern (fill the wall), shapes (draw shapes)
**You and your room**: behind (change the background), beach (beach day), blurry (blur the room), glow (glow), invisible (turn invisible), ghosts (see the past), tunnel (endless tunnel), copies (more of you), colors (change the colors), clouds (outer space)
**Change it**: again (change by itself), slider (add a slider), swatch (pick your colors), tap-sliders (play with the numbers)
**Spend aura**: hat (a pet to get), trail (a trail to get), tap-looks (looks in a tap game)

## Everything it can see and hear

Every name there is, and what it can't do. `moments` can test any single number: `"grin": "smile > 0.5"`. If it isn't here, say so and offer the nearest thing. Don't invent a name.

**Your face.** The camera. It reads one face.
- `mouth`: How wide your mouth is open. 0 to 1; at rest, 0. `mouth > 0.45` Laughing and talking open it too.
- `smile`: How big your smile is. 0 to 1; at rest, 0. `smile > 0.5` It’s measured from your resting face. Hold a smile for about 15 seconds and it starts to fade.
- `blink`: How shut your eyes are, both together. 0 to 1; at rest, 0. `blink > 0.6` One shut eye can count. Shiny glasses can hide it. Fades if held, like smile.
- `blinkLeft` `blinkRight`: How shut each eye is, by itself, for a wink. Left is the left of the screen. 0 to 1; at rest, 0. `blinkLeft > 0.6 and blinkRight < 0.4` A wink pulls the other eye a little too, so say how open that one is.
- `brows`: How far your eyebrows are up. 0 to 1; at rest, 0. `brows > 0.5` Hair or a hat can hide them. Fades if held, like smile.
- `kiss`: How far your lips push out. 0 to 1; at rest, 0. `kiss > 0.5` Saying “ooh” looks the same. It’s 0 while your mouth is open. Fades if held, like smile.
- `look`: Where your eyes look, with your head still. -1 left to 1 right; at rest, 0. `look > 0.5` Glasses and a dark room make it jump about.
- `lookUp`: Your eyes looking up, or down, with your head still. -1 down to 1 up; at rest, 0. `lookUp > 0.5` Only with your face close: near > 0.3. Shut eyes look the same as eyes that look down, so it’s 0 while they blink. If you tip your head and keep watching the screen, your eyes move too.

**Your head.** The camera.
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right; at rest, about 0. `turn > 0.5` All the way is a small turn, so you can still see the screen. Turn further and it can lose your face.
- `nod`: Looking down, or up. -1 up to 1 down; at rest, 0. `nod > 0.5` Hold it, and in about 8 seconds it takes that as straight ahead.
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left; at rest, 0. `tilt > 0.3` It counts in radians. To lean a shape with the head, turn the spot back: rot(-tilt) * (wide(uv) - wide(noseAt)). onFace(uv) does it for you.
- `near`: How near your face is. 0 far to 1 right up close; at rest, about 0.4. `near > 0.7` A laptop sees you smaller than a phone.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1; at rest, about 0.35. `circle(wide(uv) - wide(faceAt), faceWide)` For sizes in a drawing. For coming closer, near is easier.
- `faceSeen`: 1 while it sees a face, 0 when nobody’s there. 0 or 1; at rest, 1 with somebody there. `faceSeen < 0.5` A hand over your face or a dark room makes it 0. With two people there it reads one of them, unless your game uses the second face.
- `faceAt` `eyeLeft` `eyeRight` `noseAt` `mouthAt` `chinAt` `topAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up; at rest, faceAt is near (0.5, 0.55). `away(uv, noseAt)` When your face is gone they stay where they last were, so check faceSeen.

**Your hands.** The camera. It only looks for hands when your game uses one of these. They take the longest to find: a slow laptop looks 35 times a second, or 7 if it has no graphics chip.
- `hand1Seen` `hand2Seen`: 1 while it sees that hand. 0 or 1; at rest, 0. `hand1Seen > 0.5` Two hands at most. Somebody else’s hand counts too.
- `hand1` `hand2`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up; at rest, off the screen. `away(uv, hand1)` One hand is always hand1, so they can swap when the second one comes up. They stay where they last were, so check hand1Seen.
- `tip1` `tip2`: Where the tip of the pointing finger is. 0 to 1 across, 0 to 1 up; at rest, off the screen. `away(uv, tip1)` Fast moves blur, and it can jump.
- `tip1Last` `tip2Last`: Where that fingertip was a moment ago. Draw a line between the two. 0 to 1 across, 0 to 1 up; at rest, off the screen. `segment(wide(uv), wide(tip1Last), wide(tip1))` Only when hand1Seen is 1.
- `open1` `open2`: How many fingers are up, out of five. 0 is a fist, 0.4 is two, 1 is all of them. 0 to 1, in fifths; at rest, 0. `open1 > 0.3 and open1 < 0.5` The thumb counts. A hand seen from the side is hard to count.
- `thumb1` `point1` `middle1` `ring1` `little1` `thumb2` `point2` `middle2` `ring2` `little2`: Which fingers are up, each by itself. 0 or 1; at rest, 0. `point1 > 0.5 and middle1 > 0.5 and ring1 < 0.5` Hold the hand up, palm or back to the camera. The ring finger is the hardest to see.
- `pinch1` `pinch2`: How close the thumb is to the pointing finger’s tip. 0 apart to 1 touching; at rest, 0. `pinch1 > 0.7` A fist is not a pinch: the other fingers don’t matter, but the pointing finger has to reach out.
- `thumbsUp1` `thumbsUp2`: A thumbs up: the thumb straight up, the other fingers folded. 0 to 1; at rest, 0. `thumbsUp1 > 0.5` Not a thumbs down, and not a thumb out to the side.

**Your arms.** The camera. It only works them out when your game uses one of these. A slow laptop looks 45 times a second, or 12 if it has no graphics chip.
- `armLeft` `armRight`: How far up that arm is. Left is the left of the screen. 0 down, 0.5 straight out, 1 straight up; at rest, 0. `armLeft > 0.75 and armRight > 0.75` 0 while it can’t see the arm. It needs your shoulder in the picture, so sit back a little.
- `armsOut`: Both arms straight out to the sides, like wings. 0 to 1; at rest, 0. `armsOut > 0.6` A phone’s picture is narrow: they have to stand well back. Elbows out is enough when the hands are off the screen.
- `shoulderLeft` `shoulderRight` `elbowLeft` `elbowRight` `wristLeft` `wristRight`: Where each one is on the screen. 0 to 1 across, 0 to 1 up; at rest, off the screen. `segment(wide(uv), wide(elbowLeft), wide(wristLeft))` They stay where they last were, so check wristLeftSeen and so on.
- `shoulderLeftSeen` `shoulderRightSeen` `elbowLeftSeen` `elbowRightSeen` `wristLeftSeen` `wristRightSeen`: 1 while it’s sure where that one is. 0 or 1; at rest, 0. `wristLeftSeen > 0.5` Off the screen, or behind something, is 0. It never guesses.

**Your legs.** The camera. It only works them out when your game uses one of these. They have to stand back until their feet are in the picture, so lean the phone on something. We tell them to.
- `jump`: How high you’ve jumped. 0 on the floor to 1 for a big jump; at rest, 0. `jump > 0.35` Both feet have to leave the floor. Walking back isn’t a jump. It’s 0 while it can’t see your feet, so check footLeftSeen.
- `squat`: How far down you are, with your knees bent. 0 standing to 1 all the way down; at rest, 0. `squat > 0.6` It learns how tall you stand first, so don’t start the game with one. Sitting on a chair counts.
- `legLeft` `legRight`: How far up that foot is, next to the other one. Left is the left of the screen. 0 on the floor to 1 with the knee as high as the hip; at rest, 0. `legLeft > 0.5` A knee up and a kick to the side both count. A kick at the phone is hard to see.
- `hipLeft` `hipRight` `kneeLeft` `kneeRight` `footLeft` `footRight`: Where each one is on the screen. 0 to 1 across, 0 to 1 up; at rest, off the screen. `away(uv, footLeft)` They stay where they last were, so check footLeftSeen and so on.
- `hipLeftSeen` `hipRightSeen` `kneeLeftSeen` `kneeRightSeen` `footLeftSeen` `footRightSeen`: 1 while it’s sure where that one is. 0 or 1; at rest, 0. `footLeftSeen > 0.5` A phone in your hand never sees your feet. Don’t make a game wait for legs nobody can see.

**A second face.** The camera. Two friends sharing one phone, side by side. It only looks for the second one when your game uses one of these. ("players": 2 is something else: two phones.)
- `faceSeen2`: 1 while it sees two people. The first is always the one on the left of the screen, and the second the one on the right. 0 or 1; at rest, 1 with two people there. `faceSeen2 > 0.5` If they swap places, they swap here too. When one leaves, the other keeps their place, so faceSeen can be 0 while faceSeen2 is 1. Three people: it reads two of them.
- `mouth2` `smile2` `blink2` `blinkLeft2` `blinkRight2` `brows2` `kiss2`: What the second one’s face does. Each is like the one without the 2. The same as without the 2; at rest, 0. `mouth2 > 0.45` Two faces are smaller, so ask for big moves. It takes longer to read two, too.
- `look2` `lookUp2` `turn2` `nod2`: Where the second one’s eyes look, and how far their head turns and nods. The same as without the 2; at rest, 0. `turn2 > 0.5` Eyes are hard to read when two faces are small. Use the whole head if you can.
- `tilt2`: How far their head leans. The same as without the 2; at rest, 0. `tilt2 > 0.3`
- `near2` `faceWide2`: How near they are, and how wide their face is. The same as without the 2; at rest, 0. `near2 > 0.4` Two people have to stand back a little, so near is lower.
- `faceAt2` `eyeLeft2` `eyeRight2` `noseAt2` `mouthAt2` `chinAt2` `topAt2`: Where each one is, for the second face. 0 to 1 across, 0 to 1 up; at rest, off the screen. `away(uv, noseAt2)` They stay where they last were, so check faceSeen2. person(uv), lips(uv) and the other areas are both people at once.

**The phone itself.** Phones only. An iPhone asks if it’s okay when they press start. On a laptop, or if they say no, sliding a finger or pressing the arrow keys does the same, and S shakes it: it’s all built in.
- `phoneTilt`: Which way the phone tips, like a steering wheel. -1 left to 1 right; at rest, 0. `phoneTilt > 0.4` All the way is about 35 degrees. They still have to see the screen.
- `phoneLean`: Tipping the top of the phone away, or towards you. -1 towards you to 1 away; at rest, 0. `phoneLean > 0.4` It’s measured from how they hold it at the start.
- `phoneShake`: How hard the phone is being shaken. 0 still to 1 a hard shake, then it fades; at rest, 0. `phoneShake > 0.5` The camera’s picture goes blurry, so don’t ask for a face at the same time. No throwing or dropping games.

**Your shape.** The camera. You ask about a spot on the picture, and each says how much of it is that.
- `person(uv)`: person(uv): you, all of you that’s in the picture. Arms and shoulders too. 0 to 1. `mix(back, camera(uv), person(uv))` Thin hair and things you hold can go missing. It’s one shape: it doesn’t know which part is an arm.
- `halo(uv)`: halo(uv): the same shape, soft and wide. For a light around you. 0 to 1. `halo(uv) * (1.0 - person(uv))`
- `faceArea(uv)` `lips(uv)` `eyes(uv)` `insideMouth(uv)`: lips(uv) and so on: that part of the face. 0 to 1. `lips(uv) * 0.8` All 0 when there’s no face.

**What it hears.** The microphone. It’s only asked for when your game uses one of these. No words and no recording: only these numbers.
- `loud`: How loud it is, next to the loudest it has heard lately. 0 to 1; at rest, near 0. `loud > 0.6` After something very loud, normal talking reads low for about half a minute. It hears your game’s own sounds and music too.
- `pitch`: How high the voice is. It stays where it was when they stop. 0 low to 1 high; at rest, 0. `pitch > 0.6` Hum, sing or say “aaah”. Talking moves it about, and with several voices it hears one of them. Check pitchHeard.
- `pitchHeard`: 1 while it hears a clear note. 0 or 1; at rest, 0. `pitchHeard > 0.5` Whispering, blowing and noise are 0.
- `clap`: Jumps to 1 at a clap, then fades fast. 0 to 1; at rest, 0. `clap > 0.8` Any short, sharp, loud sound counts: a click of the tongue, a knock on the table.
- `bass`: How much deep sound there is, like a drum. 0 to 1; at rest, near 0. `bass > 0.5` Phone speakers hardly make any.
- `beat`: Jumps to 1 when the bass hits, then fades fast. As a moment, write only "beat". 0 to 1; at rest, 0. `"thump": "beat"` Four a second at most. Bumping the table can set it off.

**Touch.** A finger or the mouse.
- `tapAt`: Where the last tap was. The tap itself is a moment: "tap". 0 to 1 across, 0 to 1 up; at rest, the middle. `"poke": "tap"` Taps only. It doesn’t know about swipes, holding or dragging.

**Time.** Always there.
- `time`: Seconds since it started. 0 and up. `sin(time * 3.0)` For something every few seconds, use a moment: "every 2". For the very beginning: "start".
- `dt`: Seconds since the last picture, for things that build up in a step. About 0.03. `was(uv).r - dt * 0.12`

**Your game.** Only in a game or a challenge.
- `score`: Points so far. 0 and up; at rest, 0. `score >= 10` Never under 0.
- `scoreLeft` `scoreRight`: With two faces on one phone: the points of the one on the left, and of the one on the right. 0 and up; at rest, 0. `number(uv, scoreRight, vec2(0.8, 0.9), 0.2, vec3(1))` Whoever’s mouth or head caught it gets the points, and a moment about mouth2 is the second one’s. score is both together.
- `combo`: How many good ones in a row. 0 and up; at rest, 0. `combo >= 5` A bad one or a miss makes it 0.
- `bad`: How many bad ones they caught. 0 and up; at rest, 0. `bad >= 3`
- `best`: Their best score from the rounds before. 0 and up; at rest, 0. `score > best` 0 until they’ve finished one. It’s forgotten when the game closes.
- `timeLeft`: Seconds until the round ends. "round" down to 0. `timeLeft < 5` It needs a "round".
- `played`: Seconds since the round began. 0 and up. `played > 1` It stops when the round ends.
- `over`: Seconds since the round ended. 0 and up; at rest, 1000 while they play. `over < 999.0`
- `pileAt`: The top of the pile on their head. 0 to 1 across, 0 to 1 up; at rest, the top of the head. `stamp_ouch(uv, pileAt, 0.3, 0.1)` It needs "pile".

**Your friend.** Only in a game with a friend.
- `rival`: Their score right now. 0 and up; at rest, 0. `number(uv, rival, vec2(0.84, 0.91), 0.17, pink)` When it’s about lasting longest, it’s their seconds.
- `ahead`: How many you’re ahead by. It slides. Under 0 when you’re behind; at rest, 0. `0.5 + ahead * 0.05` Always 0 when it’s about lasting longest.
- `scoreGlide` `rivalGlide`: Both scores, sliding from one number to the next. 0 and up; at rest, 0. `min(rivalGlide / 8.0, 1.0)` For moving things. Write numbers with score and rival.
- `rivalGot`: Seconds since they scored. 0 to 1000; at rest, 1000. `exp(-rivalGot * 8.0)`
- `won`: 1 if you won, -1 if they did, 0 for a tie. -1, 0 or 1; at rest, 0 while you play. `won > 0.5` Also 0 before the end, so check over first.
- `rivalEnd`: How they finished: points or seconds. 0 and up; at rest, 0. `rivalEnd > 0.0` 0 if they never got there.

**What it can't do, and what to use instead.**
- Read hands and a whole body at once on a slow laptop without it getting jumpy. Use one of them. Or keep both, and ask for slow, big moves.
- Understand words. Use a shout (loud), a clap, a high or low voice (pitch), or a tap.
- Know who’s talking, or tell a voice from music. Use how loud it is, or the beat.
- See more than two faces, or a second person’s arms and legs. Use the two faces, or make it a game with a friend. Then each of you has your own screen.
- See your legs while you hold the phone. Lean it on something and stand back, or use your head, your arms and your hands.
- Find things in the room, like a cup or a pet. Draw one, and put it in your hand (hand1).
- Know who you are, how old you are or how you feel. It only gets these numbers. Call people “you” and “your friend”.
- Swipe, drag, hold or type. Use taps here. A tap game can swipe, drag and hold.
- Go on the internet, or keep anything after it closes. Put everything it needs in the game.

**What you name yourself**
- For a moment called `roar`: `roar` seconds since it last began, 1000 if it never has; `roarOn` 0 to 1 while it’s true; `roarCount` how many times; `roarLuck` a new random number, 0 to 1, each time.
- For a thing that flies called `snack`: `snack(uv)` all of them, drawn; `snackGot, snackGotAt, snackGotCount` seconds since one was caught, where, and how many; `snackGone, snackGoneAt, snackGoneCount` the same for one that got away; `snackRival, snackRivalGot` how many your friend caught, and seconds since; `snackEach, snackWhich` each of the twelve that can be out: where, how wide, how far turned, and which picture from a list.
- For a picture called `hat`: `stamp_hat(uv, at, wide, angle)` puts it somewhere; `pic_hat(q), shape_hat()` the picture itself, and its height over its width; `count_hat(), pick_hat(t, luck)` for a list: how many, and a spin that stops on one.
- For a step called `ink`: `step_ink(uv)` the picture it keeps; `was(uv)` inside the step: what it held a moment ago.

**In nearly all of them: camera**
- `camera(uv)`: the picture, the color it has at this spot.
- `wide(uv)`: this spot in screen widths, with 0 in the middle: -0.5 to 0.5 across, -0.89 to 0.89 up. For shapes and circles.
- `away(a, b)`: how far apart two places are, in screen widths.
- `mix(a, b, part)`: some of each: 0 is all `a`, 1 is all `b`.
- `smoothstep(low, high, n)`: 0 under `low`, 1 over `high`, and smooth in between. Written the other way round it goes from 1 to 0.
- `exp(-t * 6.0)`: 1 at the start, then quickly to 0. For something that jumps and settles.
- `"moments"`: a name, and when it happens. You get four numbers for each.
- `"pictures"`: a name, and an emoji, a few words or a file.
- `"things"`: what flies, one block for each kind.
- `"picture"`: how it looks: a name from `"pictures"`, or an emoji.
- `"colors"`: a name, and a color like `"#FF7A1A"`.
- `stamp_name(uv, at, wide, angle)`: draws a picture from `"pictures"`. `at` is its middle, `wide` is in screen widths, `angle` turns it.
- `number(uv, n, at, tall, color)`: a whole number. `tall` is in screen widths: 0.2 is big.
- `fromFace(q)`: a place on the head, that moves and tilts with it. `vec2(0.0, 0.0)` is between the eyes, `vec2(0.0, 0.9)` just above the hair.

**In nearly all of them: tap**
- `tap(x, y)`: you write it. It's called when a finger lands, wherever that is.
- `update()`: you write it. It's called 60 times a second. Things move here.
- `draw()`: you write it. It paints the whole picture, back to front.
- `pretend(hand, skill)`: you write it. It plays the game for `check`, with skill from 0 to 1.
- `me.score`: your points. Set it, and Valid shows it.
- `hits(a, b)`: true when they touch. Each has `x`, `y`, and `r` or `w` and `h`.
- `picture(name, x, y, size, { turn, flip, squash, alpha })`: an emoji, or a file from the pictures folder.
- `text(words, x, y, { size, color, w })`: it shrinks to fit `w`.
- `sound(name, up)`: one of the ready ones, or a file. `up` makes it higher, in half steps of a piano: 12 is one octave.
- `random(a, b)`: a number between the two, the same on both phones.
- `time`: seconds since the round started.
- `sky(top, bottom)`, `box(x, y, w, h, color)`, `circle(x, y, r, color)`, `line(x1, y1, x2, y2, color, width)`: shapes. `x, y` is the middle.
- `clamp(n, low, high)`: `n`, but never under `low` or over `high`.
- `zone(x, y, w, h, press, { words })`: a tap in this box does `press`. Call it in `draw()`. `words` is its name, for `hand.tap('…')`.

## The rules

### good: What makes it good

Read this before you write, and again when you look at `look.jpg`.

1. **They know what to do without reading.** Before the first go they see somebody play it for three seconds, with your `how`. Begin that line with what their body does: “Open your mouth to catch the donuts”, not “Stack them up!”. What they do and what changes belong in the same place: burgers pile up on their head, not in a corner.
2. **One big idea, seen in the first second.** Then one surprise when they do something.
3. **The whole picture changes, not only a corner.** Darken or tint the room, so a light has something to shine against. Nothing flat: a background gets a gradient, clouds or drifting specks, and what you draw gets shading, an edge and a movement of its own.
4. **It has depth.** The room, then things behind, then the person, then things in front: `mix(back, camera(uv), person(uv))`. Let your light fall on the person too, and glow round their edge with `halo`.
5. **It moves like something real.** Fast at first, then slow: `1.0 - exp(-t * 6.0)`. Nothing comes or goes in a single frame.
6. **It fits every face.** Put things at `mouthAt` and `fromFace`, as big as `faceWide` says. It has to work on light and dark skin, with long hair or a head scarf, near and far.
7. **Every catch feels good.** A splash, a jump in the score, a word, a sound. Three to six sounds are plenty. The end is the biggest moment.
8. **A look needs no points.** Make it so good to look at that they film it, and leave room for them to be funny, dance or talk.
9. **A game with a friend is one fight on one screen.** What you fight over is in the middle, big, and `ahead` moves it: a rope, a boat, a wall of paint. Anybody walking past can see who's winning without reading a number. You always have the same side and color. It can still turn round in the last seconds, and winning, losing and a tie each look different.
10. **It's one move, it gets faster, and it's over in under a minute.**

### limits: Every limit in one place

| | Camera (`effect.json`) | Tap (`game.json`, `game.js`) |
|---|---|---|
| `title` | 24 letters. The rest is cut off | 24 letters. More is a mistake |
| `how` | 60 letters. The rest is cut off | 60 letters. More is a mistake |
| `round` | 5 to 60 seconds. With only an `ends`, 10 minutes is the end | 5 to 120 seconds. Without one, 120 is the end |
| `sliders` and `colors` | 8 together | 8 together |
| `looks` | 6, for 50, 100 or 200. A title of 20 letters | the same |
| Sounds of your own | 8 files, up to 10 seconds each | the same |
| One picture or sound file | 6 MB | 6 MB |
| What you name | starts with a small letter, then only letters and numbers, up to 24 | the same |

Only in a camera one:

| | |
|---|---|
| `moments` | 8. `"every 0.1"` is the shortest |
| `pictures` | 24. A word can have 24 letters, and a list 2 to 24 things of up to 60 letters. No `/`, and no end like a file's: `Dr.Evil` is taken for one |
| Picture files, lists and `steps` | 8 together. So many emoji and words are fine, many files aren't |
| `things` | 6 kinds, and 12 of each kind on the screen at once |
| `steps` | 3. `"size"` is 0.05 to 1 |
| `pile` | 0.005 to 0.3, and it needs a thing that's caught by the `head` |

| Each thing that flies | Least | Most | If you leave it out |
|---|---|---|---|
| `size`, in screen widths | 0.02 | 0.8 | 0.16 |
| `every`, in seconds | 0.1 | 30 | 1 |
| `speed`, in screen heights a second | 0 | 3 | 0.5 |
| `gravity` | -4 | 4 | 0: it falls at one speed |
| `spin` | 0 | 20 | 0.6 |
| `points` | -100 | 100 | 1 |
| `from` | | | `top` |

Only in a tap one:

| | |
|---|---|
| `moves` | 1 to 3, of 26 letters each |
| `track`: a list of things | 3 to 80 of them, or a number from 5 to 80. Left out: 24 |
| `track`: `speed` | 120 to 520. Left out: 270 |
| `track`: `gap`, in seconds | 0.8 to 4. Left out: 1.1 to 1.6 |
| `track`: `checkpoints` | 0 to 5. Left out: 3 |
| `track`: something to `jump` | up to 70 tall and 110 wide |
| `track`: something to `climb` | up to 80 tall and 400 wide |
| `questions`: `ask` | 90 letters |
| `questions`: `answers` | 2 to 4, of 34 letters each |
| `questions`: `rounds` | 1 to 20. Left out: 7, or fewer if the list is shorter |
| `questions`: `seconds` | 3 to 30. Left out: 10 |
| `questions`: `last` | 1 to 3: how many times the last one counts. Left out: 1, like the others |
| A word that goes to a friend | 24 letters, and it has to be written in `game.js`. See `to-friend` |
| `send()` | one word and one number, ten times a second |
| `game.js` | 200,000 letters |

### rank: What it's won by

`"rank"` says what a leaderboard goes by, and who wins against a friend.

| `"rank"` | The best is | What counts |
|---|---|---|
| `points` | the most | the score at the end |
| `streak` | the most | the longest row of good ones without a bad one or a miss. Only in a camera game |
| `fastest` | the least time | the seconds until they got there |
| `longest` | the most time | the seconds until they were out |
| `none` | | nothing: it's only for fun. Only in a camera one |

**If you leave it out,** it's worked out for you. `check` says which one it chose. In a camera one, the first of these that fits:

1. `"ends"` waits for points or a streak, like `"score >= 10"`: `fastest`.
2. Something gives points, and there's a `"round"` or an `"ends"`: `points`.
3. There's an `"ends"`: `longest`.
4. It never ends: there's no ranking, even with things that give points. A game that people catch things in for ever has a score, and nobody can win it. Give it a `"round"`.

In a tap game it's `points`, and with a `"track"` it's `fastest`.

**No time, no place.** In a `fastest` game, somebody who runs out of time has no result. They aren't last on the leaderboard: they aren't on it.

**With a friend, when is it over?**

| | Camera | Tap |
|---|---|---|
| `points` | when the time is up. Somebody who's out early waits | the same. It's over at once if the one who's still in is already ahead |
| `fastest` | the moment the first one gets there. If the time runs out before that, whoever got further wins | the first one there has won. The other one gets 8 more seconds, only for a time of their own |
| `longest` | when only one is left | the same. If both last to the end, the points decide |

In a tap game for the fastest, `finish()` is getting there. `me.progress`, from 0 to 1, is how far along they are. Set it in `update()`: it moves the bar at the top, and decides who got further.

In a game for two, everybody has to be there. In a camera one, hiding your face for a second and a half in a `longest` game puts you out.

**First to find it wins, and it's over at once.** In a tap game, the one who finds it says so, and the other one is out:

```js
function found() { send('found'); finish(); }
function receive(what) { if (what === 'found') lose(); }
```

With `"rank": "fastest"`. Without the second line the slower one gets the 8 seconds, and goes on looking for something that's been found.

### names: Names that are taken

What you name yourself starts with a small letter, has only letters and numbers, and is used once.

**In a camera game** these are taken:

- **All the names in the docs**: what it senses, like `mouth` and `loud`; what it counts, like `score`, `over`, `played` and `won`; and every helper, like `noise`, `hash`, `number`, `star`, `heart`, `glow`, `room`, `fill`, `box`, `edges` and `seconds`. So call a moment `shout`, not `noise`.
- **The shader's own words.** `check` says so for `flat`, `smooth`, `step`, `mix`, `cross`, `main`, `texture`, `in`, `out`, `switch` and the like. For these you only get “Illegal use of reserved word”: `active`, `cast`, `common`, `filter`, `fixed`, `half`, `input`, `long`, `output`, `patch`, `public`, `sample`, `short`, `static`, `this`.
- **Everything that starts with `k_`.**

So not `cast` but `spell`, not `filter` but `tint`, not `star` but `gold`. A picture can have any name, because in the shader it's `stamp_star`.

**In a tap game** a name of your own hides ours. `let near = 3` works, and then the camera never comes on. `let time = 0` works too, and then `time` is yours and stands still.

### clocks: Which time is the same for both

| | Starts at 0 | After “play again” | The same on both phones |
|---|---|---|---|
| `time` in a camera one | when it opens | goes on | no: one of you opened it first |
| `played` in a camera one | when the round starts | starts again | yes |
| `timeLeft` | counts down from `"round"` | starts again | yes |
| `time` in a tap one | when the round starts, after 3-2-1 | starts again | yes |

So in a camera game, use `played` for anything both players should see at the same moment, and `time` for things that only sway or shimmer.

**What starts again with every round:** `score`, `combo`, `bad`, how often each moment has happened, what's flying, and what a step has kept. In a tap game all of `game.js`: it runs again from its first line. **What stays:** only `best`, until they close it. Nothing is kept after that.

**The 3-2-1.** In a tap game `update()` doesn't run yet, `time` stays 0, and taps are thrown away. `draw()` does run, even before the first `update()`. So give everything a place to start on the first line, not in `update()`.

**Later.** In a tap game `after(2, () => { … })` does something two seconds from now. `setTimeout` works too, and both follow the round's clock: they stop when the round does. `wave(2, 0, 10)` swings from 0 to 10 and back every 2 seconds, and never stops, not even at the end.

### harder: Getting harder

Two numbers mean how it starts and how it ends up.

```json
"round": 20,
"things": { "donut": { "picture": "🍩", "every": [1.2, 0.5], "speed": [0.4, 0.8], "caught": "mouth" } }
```

At the start a donut comes every 1.2 seconds, at the end every 0.5. In between it changes evenly: after 10 of the 20 seconds it's 0.85.

- **Without a `"round"`** it gets there in 30 seconds, evenly, and then stays that hard. That's the case in a game that only has an `"ends"`.
- Only `every` and `speed` can have two numbers. A slider's name can stand for one number, but not inside a pair.
- Nothing comes like clockwork: each wait is up to 15% longer or shorter, and each speed up to 12% faster or slower. Both players get the same ones.
- The first of each kind comes after 0.3 seconds, and half a second later for each kind above it in the list. So the kind you write first comes first.

In a tap game you do it yourself: `const speed = mix(200, 400, clamp(time / 30))` goes from 200 to 400 in 30 seconds.

### to-friend: What you can send a friend

In a camera game nothing has to be sent: Valid sends the score, what they caught, and how they ended. In a tap game there are two ways.

- **What you put on `me`** gets there by itself, ten times a second. `me.x = 90` on your phone is `rival.x` on theirs. For places, and for how things are right now.
- **`send('snow', 3)`** is for something that happens once. Their game gets it in `receive(what, n)`.

| What | Does it get there? |
|---|---|
| A number | yes, with two places after the dot: 1.234 becomes 1.23 |
| Yes or no | yes |
| A word that's written in `game.js` in quotes, up to 24 letters: `me.hat = 'crown'`. And what `swipe(way)` gives you | yes |
| Words put together while it runs: `` me.said = `${n} left` ``, or something out of a longer text | no. The game goes on without it, and `check` says “Only words written in game.js can go to a friend” |
| A list, or a thing with parts: `me.at = [90, 200]` | no, and `check` says so. Send the numbers one by one: `me.x`, `me.y` |
| A picture, a sound, what the camera sees | never |

So a friend can never read something a player made up. For more than one answer, send its number, and look the words up in a list both phones have: `const lines = ['Nice!', 'Oh no!']; … text(lines[rival.said ?? 0], 180, 200)`.

**Two sends in a row: the second is lost.** Anything you `send()` within a tenth of a second of your last one is dropped, whatever word it is, and nothing says so. So never send two things at once, and don't answer a friend's `send()` with one of your own: you may just have sent something yourself. Put the answer on `me`. If it changes twice in a tenth of a second they only see the last, so count up, and don't switch something on for an instant.

**Did it hit them?** Only their phone knows if they were hiding, so their phone decides, and counts:

```js
me.hits = 0;
let counted = 0;
function swipe() { send('pillow'); }                                              // you throw
function receive(what) { if (what === 'pillow' && !me.hide) me.hits += 1; }       // on the phone that gets it
function update() {
  me.hide = finger.held > 0.2;
  if (rival.hits > counted) { counted = rival.hits; me.score += 1; }              // back on yours: it was a hit
}
```

`tap-send` is a whole game of it.

**Before the first news, `rival` has only `here`, `score` and `progress`.** All the rest is empty: `picture('🐱', rival.x, 300)` shows nothing, and a sum with it goes wrong. Say what to use until then: `rival.x ?? 180`. Playing alone it stays empty, so ask first: `if (rival.here) …`.

`x`, `y`, `up`, `turn` and `progress` glide from one number to the next, so they look smooth. Any other number jumps.

### asks: What a moment and an end can ask

`"moments"`, `"ends"` and a thing's `"while"` are all written the same way: a name, a sign, a number.

| | |
|---|---|
| One test | `smile > 0.5` |
| Signs | `>` `<` `>=` `<=` |
| Two names | `hand1.y > hand2.y`, `score > best` |
| More than one | `smile > 0.5 and played > 1`: all of them have to be true |
| Only in `"moments"`, and only by themselves | `"tap"`, `"beat"`, `"start"`, `"every 2"` |

**Names it knows:** every single number in “Everything it can see and hear”, `.x` and `.y` of every place, and your own. For a moment called `grin` that's `grin`, `grinCount` and `grinLuck`. For a thing called `donut`: `donutGot`, `donutGotCount`, `donutGone` and `donutGoneCount`.

**What it can't read:** `or`, `not`, `=`, brackets, sums like `best + 5`, a slider, and `time` (use `played`). `grinOn` is only for the shader: here you write the test of `grin` again.

**One or the other.** There's no `or`, so give each its own moment. In the shader `max(leftOn, rightOn)` is either of them. To end on either, let both give a point, and end on `score >= 1`.

**When it goes off.** Once, at the moment all of it becomes true. Then it has to stop being true before it can go off again. So that it doesn't flutter, it stops a little later than it starts: `smile > 0.5` starts at 0.5 and stops at 0.42.

**A pause in between.** A moment can ask how long ago it was itself. This one goes off at most every 2 seconds, and again and again while the hand stays open:

```json
"moments": { "fire": "open1 > 0.7 and fire > 2" }
```

`fireOn` is then only 1 for an instant. Draw with `fire`, the seconds since.

**In what order.** They're worked out from top to bottom. A moment that uses another one's name comes after it in the list, or it sees what was true one picture ago.

### counting: What gives a point, and what takes one

**Things that are caught**, in a camera game:

| | `score` | `combo`, the row | `bad` |
|---|---|---|---|
| A good one is caught | up by its `points` | up by 1 | |
| A good one gets away | stays | back to 0 | |
| A bad one is caught (`points` under 0) | down, but never under 0 | back to 0 | up by 1 |
| A bad one falls past | stays | stays | |

A good one that hits the floor costs no points. To make it cost something, end the round on it: `"ends": "phoneGoneCount >= 3"`.

**Moments.** `"points": { "grin": 1 }` gives a point each time the moment begins. A smile that's held for ten seconds began once, so it's one point. They have to stop and start again for the next one.

To give a point for every second they hold it, let a clock begin it:

```json
"moments": { "go": "every 1", "grin": "go < 0.5 and smile > 0.5" },
"points": { "grin": 1 }
```

`go` is how long ago the clock last went. It has to come first in the list, because moments are worked out from top to bottom.

**Only `effect.json` gives points.** What `effect.glsl` works out by itself can't get into `score`. In a tap game you write it: `me.score += 1`.

### game-js: What works in game.js

It's plain JavaScript, with nothing around it. No web page, no imports, no libraries.

| Works | Isn't there | Use this |
|---|---|---|
| `let`, `const`, functions, `if`, `for`, classes | `import`, `export`, `require` | one file, `game.js` |
| Lists and objects, `.map`, `.filter`, `.find`, `Map`, `Set` | `document`, `window`, `canvas` | `box`, `circle`, `picture`, `text`, `pen` |
| `Math.sin`, `Math.hypot` and all the rest of `Math` | `requestAnimationFrame` | `update()` and `draw()`, which are called for you |
| `` `${score} left` `` and other ways to make words | `Image`, `Audio` | `picture('pictures/cat.png', …)`, `sound('pop')` |
| `setTimeout`, `setInterval` | `localStorage` | `best`. Nothing else is kept after it closes |
| `console.log`: `check` prints the first 8 | `fetch`, `WebSocket` | nothing: a game can't go on the internet |
| | `alert`, `prompt`, typing a word | `button()`, one for each answer |
| | `eval` | |

**Two kinds of chance.** `random()`, `pick()` and `shuffle()` give both phones the same. `Math.random()` is different on each: use it only for sparks and other things nobody plays with.

### pen: Drawing anything else

`pen` is for what `box`, `circle`, `shape` and `line` can't do: curves, gradients, dashes, shadows, clipping. It's what a web page calls a 2D canvas context, with `arc`, `fillText` and the rest, 360 across and 640 down on every phone. Only what reads a picture back is taken out: `getImageData`, `putImageData` and `createImageData`. So a game can't look at somebody's camera picture.

Inside `world(() => { … })` it moves with the game's camera, like everything else there. Outside, it stays on the screen.

```js
function draw() {
  sky('#101430');
  pen.save();                                  // keep how things were
  pen.translate(180, 320);                     // 0, 0 is now the middle of the screen
  pen.rotate(time);                            // and it turns
  const shine = pen.createLinearGradient(-60, 0, 60, 0);
  shine.addColorStop(0, '#FF5C8A');
  shine.addColorStop(1, '#FFC93C');
  pen.fillStyle = shine;
  pen.beginPath();                             // always begin a new shape, or the last one is drawn again
  pen.ellipse(0, 0, 90, 40, 0, 0, 7);
  pen.fill();
  pen.restore();                               // put it all back, or everything after this is turned too
}
```

## When it goes wrong

### reading: How to read what check says

- **“To fix”**: it can't be played yet. Fix the first line first: one mistake often makes three messages.
- **“It works”** with lines under it: it can be played, and those lines say what's weak. Lines that begin with FIX aren't a matter of taste.
- **A line number** counts from the top of that file.
- **In a camera one, “To fix” draws nothing.** `look.jpg` is then still the one from before. Read `look.txt` or what `check` printed, not only the picture.
- **“The most anybody could score is …”** and **“nobody can beat …”** come with questions and a track. They're for you: is a good round close to it, or far away?
- **Nothing it says is about fun.** That's what `look.jpg` is for, and `first.jpg` if it's there. Look at them every time.

| You ran | You get |
|---|---|
| `check` | three people, or the whole round of a tap game |
| `check --show grin` | the moment it happens, closely: a moment, a thing, a look. In a tap game `tap`, `swipe up`, a sound or a button's words |
| `check --show 12` | twelve seconds in |

### nothing: Nothing shows

Camera:

| What you see | Why | Do this |
|---|---|---|
| Only the camera picture | the last line is still `return camera(uv);` | return what you mixed: `return col;` |
| Only the camera picture | a later line starts again with `camera(uv)`, so everything before it is painted over | `camera(uv)` first, then each thing on top of `col` |
| Things fall in the check's words but not in the picture | a thing is never drawn by itself | `vec4 p = donut(uv); col = mix(col, p.rgb, p.a);` |
| A black box around the picture | `col = p.rgb` without its see-through part | `mix(col, p.rgb, p.a)` |
| It isn't at the place you gave | places are 0 to 1 here, not 0 to 360 | `vec2(0.5, 0.8)` |
| It's gone when the hand is gone | `hand1` is then off the screen | multiply by `hand1Seen` |
| It's behind the player | it's in the background you mix with `person(uv)` | draw it after that line |
| Spots or all of it show the plain camera | a sum without an answer there: divided by 0, or `normalize` of nothing | `max(x, 0.001)` under the line |
| Nothing after a moment | `exp(-grin * 4.0)` is only big right after it. `grin` is 1000 before the first time | use `grinOn` for “while it's true” |

Tap:

| What you see | Why | Do this |
|---|---|---|
| An empty sky | `sky()` comes after the rest | first the sky, then things from far to near |
| It isn't at the place you gave | places are 0 to 360 and 0 to 640 here, not 0 to 1 | `circle(180, 128, …)` |
| Nothing moves | it's moved in `tap()`, which happens once | move it in `update()` |
| Things in `world()` are gone | the camera looks somewhere else | `follow(hero.x + 80, 320)` before it |

### never: It never goes off

| What you see | Why | Do this |
|---|---|---|
| Nobody can do it | the number is too high: `mouth > 0.95` | look the name up. Most are good at 0.5 |
| It can't be true at all | two parts fight: `mouth > 0.5 and kiss > 0.5` | one part, or two moments |
| Arms never work | it can't see the shoulders | they have to stand back. Say so in `"how"` |
| Legs never work, or it waits a long time to start | it can't see both feet | lean the phone on something, and stand well back |
| The second person does nothing | no name with a 2 is used, or `scoreRight`. Only then does it look for a second face | see `hats` |
| Tipping the phone does nothing | it's a laptop, or somebody said no when the iPhone asked | the arrow keys, S, or a finger that slides. See `globe` |
| It works for you, `check` says nobody got it | the people in `check` do one thing at a time. They don't hold up both hands for two separate tests, or do one thing and then another | open it in the browser and try it yourself. If it works there, it's fine |
| It never goes off again | it never stopped being true | they have to stop and start again. See `asks` |
| `"tap and mouth > 0.5"` or `"every 2 and …"` can't be read | `tap`, `start` and `every` only work by themselves | see `asks` |
| A tap game doesn't ask for the camera | you made a variable of your own with that name, like `let near = 3` | give yours another name |
| A button does nothing | `button()` was called in `tap()` or only once | call it in `draw()`, every time |
| `receive` is never called | the word isn't written in `game.js`, or you're alone | see `to-friend` |

### always: It goes off all the time

| What you see | Why | Do this |
|---|---|---|
| It's on while they sit still | the number is too close to the resting one. `near` rests at 0.4, a head is never quite straight | look up what it is at rest, and stay well over it |
| Talking and laughing set it off | `mouth > 0.2` | 0.45 or more |
| Any noise sets it off | it hears the room, and the game's own sounds too | `loud > 0.6`. In a game you play with your voice, keep its own sounds short, and wait until it's quiet, `loud < 0.3`, before the next shout counts |
| A tap game gives sixty points a second | `if (mouth > 0.5) me.score += 1` is in `update()`, which runs sixty times a second | count it once: `if (mouth > 0.5 && !was) me.score += 1; was = mouth > 0.4;` |
| A sound rattles | `sound()` is called in `draw()` or on every step | play it where the thing happens, once |
| It ends at once | the end is true from the start: `loud < 0.2` | add `and played > 2` |

### slow: It's too slow

On a phone a picture has to be ready in time, sixty times a second.

- **Camera.** The time goes into reading pictures. `camera(uv)` costs one read, `cameraSoft` and `fbm` cost many. Never put them in a loop. Read once, keep it in a `vec3`, use that. A loop of 12 things that are each only a circle is fine. `if (d > 0.3) continue;` skips what's far away.
- **A step** with `"size": 0.5` costs a quarter of one with 1, and nobody sees it in something soft.
- **Tap.** Draw only what's in view: `if (seen(thing))`. Take things off the list when they're gone: `rocks = rocks.filter(r => r.y < 700)`. A list that only grows makes it slower and slower.
- Thirty sparks look as good as two hundred.

### phones: It's different on the two phones

| What you see | Why | Do this |
|---|---|---|
| Different things fall | `Math.random()` is different on each phone | `random()`, `pick()`, `shuffle()` |
| The same at first, then not | they give the same numbers in the same order. One phone asked for one more, because of a tap | deal everything on the first lines, or ask at fixed times |
| A camera game isn't in step | `time` started when each of them opened it | `played` |
| The friend isn't there at first | nothing has come across yet | `rival.x ?? 180` |
| The friend jumps from place to place | only `x`, `y`, `up`, `turn` and `progress` glide | use one of those names, or `glide()` it yourself |
| Both say they were first | news takes a moment to get there | let each phone decide only about its own player, and Valid about who won |
| One phone shows a hit and the other doesn't | both worked it out for themselves | the one who's hit decides, and counts it on `me`. See `to-friend` |
| Some of what you `send()` never gets there | it came within a tenth of a second of the last one | send one thing at a time, and put the rest on `me`. See `to-friend` |

### odd: It looks wrong

| What you see | Why | Do this |
|---|---|---|
| Circles are eggs | `length(uv - at)` counts across and up the same, and a phone is taller than wide | `away(uv, at)`, or `wide()` first |
| It's too small or too big on other people | the size is a plain number | `faceWide * 1.2` |
| A hat slides off when they lean | it's placed over `topAt` with plain numbers | `fromFace(vec2(0.0, 0.9))`, and `tilt` as the angle |
| Fire or light turns white | light is added to a light room | darken the room first: `camera(uv) * 0.6 + …` |
| A dark face disappears | the colors were made for one person | look at all three, and keep `luma` differences |
| The edge of the hair is rough | the shape from the camera isn't perfect | a soft light behind it with `halo(uv)`, or a background that isn't much darker or lighter than the room |
| Words are cut off | they're wider than the screen | camera: draw them smaller, or on two lines. Tap: `{ w: 320 }`, and they shrink |
| Your picture is under the score | the bar goes down to 58 | begin at `TOP`, or `"top": false` |
| It flickers | a new `hash` or `Math.random()` for every picture | tie it to something that stays: the number of the thing, `floor(time * 3.0)` |

### scoring: The points are wrong

| What you see | Why | Do this |
|---|---|---|
| Ten seconds of smiling is one point | a moment counts when it begins | see `counting` |
| Missing costs nothing | that's how it is | end the round on it: `"phoneGoneCount >= 3"` |
| What the shader sees gives no points | only `effect.json` can give them | make it a moment, or a thing that's caught |
| The last question should count double | it counts once if you say nothing | `"last": 2` |
| The one with the most points didn't win | with `"ends": "score >= 10"` the fastest one wins | `"rank": "points"`. `check` says in one line which one it is |
| There's a score, but no winner | nothing ends it | add `"round"`. See `rank` |
| Standing still wins, or tapping all the time | nothing is ever lost | a wrong one costs. Something comes for them |

### running: The check itself won't run

| It says | Do this |
|---|---|
| There’s no effect.json or game.json here. Run this in the folder of your challenge or game. | go to that folder first, or name it: `check my-game` |
| To look at it from here, this needs Chrome or Edge. | open the studio in their browser instead. `look.jpg` and `look.txt` are saved there after every change |
| The browser didn’t start. Nothing is wrong with your files: run it again. | run it again. Close a few heavy programs |
| It took over two minutes to draw. | loop fewer times: see `slow` |
| Your sandbox won’t let this open a page on this computer. | ask them if you may run the same command outside of it |
| The studio didn’t start. | the line with `--stay` keeps it in this window |
| The studio isn’t open. | nothing to stop. It's fine |
| There’s no example called … | pick one from the list it gives |
| This browser can’t draw effects. | the newest Chrome or Safari |
| The pictures came out empty. That’s our mistake, not yours: check without --show. | just that |

### say-effect: What it says about effect.json

| It says | Why, and what to do |
|---|---|
| effect.json isn't JSON | a comma too many or missing, or a comment. JSON can't have comments. The end of the message says where |
| effect.json should be one object. | everything goes inside one `{ }` |
| we don't know "…". Use … | a name it doesn't have, often a typing mistake. The list is all there is |
| "title" is missing. | write one, up to 24 letters |
| "…" should be an object. / should be an object. | it needs `{ "name": … }`, not a list or a word |
| has to start with a small letter and use letters and numbers only | `redBall`, not `Red-ball` |
| is a word the shader already uses | see `names`. `gold` instead of `star` |
| is used twice | a moment, a thing, a color and a slider can't share a name |
| should be the name of a .glsl file. / there's no … in the folder. | the file is missing, or its name is spelled differently |
| The most is 3 steps. / The most is 8 moments. / The most is 6 things. / The most is 24 pictures. / The most is 8 sound files. / The most is … looks. | see `limits`. For more moments, let one ask and its luck pick |
| The most is 8 sliders and colors together. | keep the ones somebody would really change |
| sliders.… should be [least, most, start]. | three numbers, and the start between the other two |
| colors.… should be like "#FFB15E". | six letters or numbers after the `#`. No names, no `#FFF` |
| moments.…: "…" isn't one we can read. | `or`, brackets, sums, or a name it doesn't have. See `asks` |
| "ends" is what ends a round | the same. `"tap"` and `"every 5"` can't end one |
| "while" is like "mouth > 0.4". | the same |
| "points" is what a moment is worth / there's no moment called … | `"points"` at the top is for moments. For a thing, write it inside the thing |
| is a number from -100 to 100. | and not 0 |
| a list has 2 to … in it. | one alone isn't a list |
| isn't an emoji, up to 60 letters, or a picture in the folder. / there's no picture called … | the file isn't in `pictures`, its name has a space in it, or it's over 6 MB: those are left out |
| we couldn’t open it. | the file is broken, or it's another kind with a wrong ending |
| Too many picture files, lists and steps | put several pictures into one list. Emoji and words are free |
| there's no picture called … in "pictures". | a thing's `"picture"` is a name from `"pictures"`, or one emoji |
| "…" is a number from … to … | see `limits`. Only `every` and `speed` can have two |
| "…" is one of … | `"from"` and `"caught"` only know those words |
| nothing here is called that. It can be … | a sound's name is a moment, a thing with `Got` or `Gone`, or `start`, `tick`, `end` and the others it lists |
| isn't one of ours … or a file in the folder's sounds. | ten sounds are ready. A tap game has more of them |
| "rank" is one of … / needs "ends" / needs a round that's over sometime / needs something to catch | see `rank` |
| A video challenge is for one person. Two players is a game | take `"kind"` out, or `"players"` |
| "…" is … letters long. The most is …, and the rest is cut off. | `"title"` has 24 letters, `"how"` has 60, and so has one of a list. A picture made of words has 24: break it into two |
| Two faces are for two people sharing one phone, and "players": 2 is a phone each. | names with a 2, like `mouth2`, or `"players": 2`. Never both. See `share` |
| To be a game… it still needs … | a way to win, and an end. It says which is missing |
| Two players needs a way to win. | take `"rank": "none"` out |
| "pile" is how much taller each point makes the pile / needs a thing that's caught by the head. | see `pile` |
| should be like { "title": "Gold crown", "price": 100 } / can say title and price / costs … aura. Those are the only prices. | a look is only a title and a price |
| aura is for how things look. It can't buy playing, winning or a surprise. | the title has a word like win, points or lucky in it. Name what it looks like |

**These say all of it themselves:** "round" is how long a game lasts, 5 to 60 seconds. · "kind" is "challenge" or "game". · "players" is 1 or 2.

### say-shader: What it says about effect.glsl

| It says | Why, and what to do |
|---|---|
| it needs vec3 effect(vec2 uv) { ... }. | that one has to be there, written just like that |
| 'x' : undeclared identifier | a name that isn't there. Spelled wrong, used before the line that makes it, or a tap name in a camera file |
| cannot convert from 'const int' to … / wrong operand types | write `2.0`, not `2`. Numbers in a shader have a dot |
| no matching overloaded function found | a helper got the wrong things: a `float` where a `vec2` goes. Look it up in the list of names |
| Illegal use of reserved word | a moment, thing, slider or color has a name that's taken: see `names` |
| syntax error | a `;` or a bracket missing, mostly on the line above |
| "…" is one of our numbers already. Call your function something else. | `float smile(…)` can't be yours |
| use for loops with a fixed end, not … | `for (int i = 0; i < 12; i++)`, and `break` when you're done |
| a loop has to count between two plain numbers | not `i < score`. Go to the most there can be, and `break` |
| counts a loop, so don't change it anywhere else. | use another name there |
| count in whole numbers here (int), or stay under 4096 with steps of 0.01 or more. | tiny steps and huge numbers stand still in a shader, so the loop would never end |
| its loops go round … for every spot on the screen. | see `slow` |
| it does … small sums for every spot on the screen. / its steps do … small sums together for every spot on the screen. | too much is done for each spot, whatever the loops. `fbm` is 2,200 small sums, `noise` 300, each of your things 3,000. Take one out of a loop first |
| it's too heavy: one picture would take this phone or computer over … seconds. Loop fewer times. | it was tried very small first, and never drawn. See `slow` |
| an array has a plain number for its size, … at most, like float a[7]. / its arrays hold … numbers. | short lists only. Three circles don't need one |
| this … doesn't close anything. / this … is never closed. | count the brackets from that line |
| … calls itself, so it never ends. | a function in a shader can't use itself. Use a loop |
| too many ifs and loops inside each other. / too many brackets inside each other. / too many functions calling each other. / the most is … loops | make it simpler. A loop inside a loop is nearly always enough |
| main is ours. Yours is vec3 effect(vec2 uv). | take `main` out |
| only plain letters outside comments | an emoji, an accent or a curly quote in the code. Pictures go in `"pictures"` |

**These say all of it themselves:** only line that may start with # is “#define NAME number”, once for each name. · leave out the #. · leave out the backslashes, in comments too. · … is ours. Names that start with k_ or gl_ are taken. · … can't have two _ in a row. · leave precision out: it's set already. · leave mediump out. · leave lowp out. · it's … letters long. The most is ….

### say-camera: What it says about how it looks and plays

| It says | Why, and what to do |
|---|---|
| FIX: it flashes … times in a second. Three is the most. | fast flashing can make people ill. Slower, softer, or only a part of the picture |
| SLOW: … ms a frame. Keep it under 14 | check once more first: a busy computer is slow too. Then see `slow` |
| nobody can get a … over … | the round is over before there are that many. A smaller number, or more things |
| FIX: the look "…" changes nothing you can see. | use `crownOn` in the shader. It's 1 for somebody who has the look on |
| FIX: …% of the picture has no color | a sum without an answer: see `nothing` |
| "how" doesn't say what their body does. | begin with it: “Open your mouth to…” |
| FIX: nobody got a single point in three whole rounds. | see `never` |
| Nobody got "…" to happen, so … of something else. | see `never` |
| WEAK: "…" hardly changes the picture. | make it bigger. A friend across the room should see it |
| It looks for hands and … at the same time. | an old laptop gets slow and jumpy. Use only one of them, or ask for slow, big moves |
| Never went off in the pictures: … | not always wrong: a record can't be beaten in the first round, and only a few seconds are shown. Ask with `--show` |
| Not heard: … | the same, for sounds |
| --show can't find "…" here. It can show … | it needs one of those. `--show "flip 3"` is the third time, and `end` and `miss` are there too. With a friend, so are `win`, `lose` and `tie` |
| Most points wins … / Fastest time wins … / Longest time wins … | not a mistake: what it's won by, and what goes on the board. If that isn't what they meant, see `rank` |

### say-game: What it says about game.json

| It says | Why, and what to do |
|---|---|
| There's no game.json yet. / There's no game.js yet. | only a `"track"` or `"questions"` can do without a `game.js` |
| this isn't JSON yet. / game.json should be one { object }. | a comma too many or missing, or a comment |
| isn't something it can say. | a name from a camera game, or a typing mistake. It says what's nearest |
| "…" is missing. / is … letters long. The most is … | see `limits`. A long one isn't cut off here |
| "moves" says what your finger does | it needs at least one. Valid shows it before the first go |
| "…" isn't a move. | it lists them all. `swipe up`, not `swipeUp` |
| "looks" is up to six of … / a look's name is one word / look "…" needs a "title" of up to 20 letters. / can say title and price / costs … aura. Those are the only prices. / aura is for how things look. | a look is only a title and a price, and never helps |
| pick one, "track" or "questions". | one game can't be both |
| a "track" is won by the "fastest". / "questions" are won on "points". | take `"rank"` out |
| "track" needs "kinds" / a kind's name is one word / track kind "…" needs "do" / can say do, picture, wide and tall | `"cone": { "do": "jump", "picture": "🚧" }` |
| nobody can jump over "…". / "…" is too big to climb. | make it smaller: see `limits` |
| a track's "course" is a list of its kinds in order, or how many to pick / the course has "…", and "kinds" doesn't. | a name in the list that isn't in `"kinds"` |
| uses …, and it isn't in the folder. | put the file in `pictures`, or use an emoji |
| needs an "ask" of up to 90 letters. / needs 2 to 4 "answers" of up to 34 letters each. | shorter is better anyway |

**These say all of it themselves:** the move "…" needs what it does, in 26 letters at most. · three moves at most. · "players" is 1 or 2. · "rank" is "points" (most wins), "fastest" (first to finish) or "longest" (last one in). · "round" is how many seconds it lasts, from 5 to …. · "friend" is how good the pretend friend is, from 0 to 1. · "face" is true or false · "top" is true or false. · "music" is … · "sliders" looks like … · a slider's name is one word · slider "…" is [least, most, start] · "colors" looks like … · a color's name is one word · color "…" is written like "#4FC3FF". · eight sliders and colors at most, together. · "track" can say kinds, course, speed, gap and checkpoints · a track's "gap" is the seconds between things · a track's "speed" is 120 to 520 · a track has 0 to 5 "checkpoints". · "questions" needs a "list" · can say list, rounds, seconds and last · … can say ask, answers and picture · … is { "ask": "…", "answers": ["the right one", "…"] } · has the same answer twice. · question … is in the list twice. · "rounds" is how many questions one game asks · "seconds" is how long you get for each question · "last" is how many times more the last question is worth

### say-code: What it says about game.js

| It says | Why, and what to do |
|---|---|
| there's nothing called …. | spelled wrong, or it was made inside another function. Make it on the first lines with `let` |
| there's no … here. | like `document`. There's no web page: see `game-js` |
| … needs a number for …, and got …. | something is empty: a place you haven't set |
| rival.… is empty until your friend's first message, and always when somebody plays alone. / a sum used … before it was there | drawing it is fine: nothing comes out until it's there. For anything else write `rival.x ?? 180`, or ask `if (rival.here)` |
| … isn't there yet when a round begins. | the first lines run before a round. Use it inside `update()` or `draw()` |
| rival.… never comes: nothing in game.js sets me.… | your friend gets what you put on `me`. Set it in `update()`, or it's spelled another way there |
| something here is empty, so it has no .…. / something here is empty, so its .… can't be set. | `paws.find(…)` found nothing. Ask first: `if (paw) …` or `paw?.x` |
| … isn't something you can call. | a number or a list with `()` after it, or a word like `split` you spelled another way |
| … is used before the line that makes it. / is made twice. | move it up. Give one another name |
| … belongs to the stage and can't be changed. | `time`, `me`, `best` and the rest are ours. Another name for yours |
| the code can't be read from … | a comma, bracket or quote missing just before it |
| this … is never closed. / this … has no … before it. / the words here are never closed. / this /* is never closed with */. / this … needs a … before the … | count the brackets from that line |
| leave out import and export. | everything goes in this one file |
| this loop never ends. / something here calls itself forever. / this makes a list far too long. | check what makes it stop |
| a game can't reach the internet or run code made out of words. / the stage does this for you. / the stage calls draw() for you | see `game-js` |
| game.js needs a function draw() | that's the one it can't do without |
| game.js is over 200,000 letters long. | pictures go in the `pictures` folder |
| me.… is …, so your friend doesn't get it. / send(…) goes nowhere: … | the game goes on without it. Numbers, yes or no, and words written in game.js can go to a friend, one at a time. See `to-friend` |
| me.… isn't a number any more | a sum before it used something empty |
| … doesn't go to your friend: … / me has more than … things in it. | a name of up to 24 letters, written in game.js. 40 of them at most |
| a bracket here closes something that isn't yours. / this can't be read. | count the brackets again: there's one too many |
| me.… should be a number | `me.score` or `me.progress` got a word, or a sum without an answer |
| hits needs two things with an x and a y | give it `{ x, y, r: 10 }`, not two numbers |
| … needs a color like "#4FC3FF" | a number or nothing got there. Write the color in quotes |
| button needs what it does, last / zone needs what it does, last / after needs what to do / world needs what to draw | the last thing you give it is a function: `() => { … }` |
| there's no picture called … / there's no sound called … | it says what there is |
| person's pose is … / hand.show can do head, … / hand.swipe goes "up", "down", "left" or "right". | only the words it lists |

**These say all of it themselves:** this was made with const, so it can't change. Use let. · shape needs three points or more · text got nothing to write. · … needs a list with something in it. · follow needs a zoom above 0. · repeat needs 4 or more between things. · course needs a gap above 0.

### say-play: What it says about how a tap game plays

| It says | Why, and what to do |
|---|---|
| The pretend player never touched it. | write `pretend(hand, skill)`. Without one, nobody plays |
| Nothing happens when somebody plays. | what `tap()` changes isn't drawn, or `pretend` taps next to it |
| me.score never changes. | nothing gives points, or the pretend player never gets one. If you don't want a score, it's `"longest"` |
| The first look can't show "…" | every move in `"moves"` has to be done by `pretend` in the first 15 seconds. Take out the ones it doesn't do |
| It never ends. | add `"round"`, or call `finish()` or `lose()` |
| Alone, it never ends. / Alone, the picture is blank for a while. | with nobody else there, `rival` is empty. Ask `rival.here` first |
| … picture is blank … | nothing is drawn yet. `draw()` runs before the first `update()`. Start with `sky()`. Two plain colors count as blank too |
| … picture never changes. / … changes from … s. The game is stuck there, or the pretend player is. | the game stands still, or the pretend player is stuck |
| Doing nothing does as well as playing. | something has to come for them |
| Tapping everything beats playing well. | a wrong tap costs a point |
| … is cut off by the edge of the screen / … sticks out of its card / … is too small to read on a phone / … is under the score bar / … are on top of each other | give `text` a `w`, 14 or more for `size`, and a place of its own |
| It's too slow / It gets slower as it goes / It's a little heavy | see `slow` |
| "…" is what the …, and game.js also makes its own. | the same name twice. Rename yours |
| The look "…" changes how the game goes. / The look "…" can't be seen. | a look changes only the picture, and it has to change that |
| The picture "…" came out blank. | that part of the round has nothing in it |
| Nothing called "…" happened, whoever played. These did: … | `--show` needs one of those, or `miss`, `win`, `lose`, `tie`, `end` |
| Nobody got it to end that way / Nobody ever loses a point here | that can't happen in this game. If it should, something is missing |
| … never moves: call … in update(). | `jump()`, `vx` and `vy` do nothing by themselves. `hero.move({ floor: 520 })` |
| The most points win … / The fastest wins … / Whoever lasts longest wins … | not a mistake: what it's won by, and what goes on the board |
| It was over after … s, so these are the last pictures. | ask for an earlier second |

## Your face

### fire: Open your mouth
It sees how wide your mouth is, from shut to a big yell. Laughing and talking open it too, so ask for a wide one.
They might say: “When I open my mouth, breathe fire”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `mouthAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.

**The smallest one that works**
```json
"colors": { "flame": "#FF7A1A" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 q = wide(uv) - wide(mouthAt);                    // this spot, measured from the mouth
  float far = 0.02 + 0.7 * mouth;                       // the wider the mouth, the longer the flame
  float side = abs(q.x) / max(0.04 - q.y * 0.4, 0.01);  // 0 in the middle, 1 at the edge. Lower down it's wider
  float fire = smoothstep(1.0, 0.2, side) * smoothstep(-far, -far * 0.3, q.y) * step(q.y, 0.0);
  return camera(uv) + flame * fire * mouth * 1.5;       // light is added to the picture
}
```

**Where it goes wrong:** Waiting for a mouth that's hardly open, like `mouth > 0.1`. **What you see:** It goes off while they talk or laugh. Ask for 0.45 or more.
**Test it:** `check` opens the mouth by itself. The flame has to be there from the third picture, start at the lips, and be gone in the last.
**Goes well with:** shout, magic, mouthful. **The one in the picture:** `everything/fire/`.

### smile: Smile
The bigger you smile, the more it does. It learns your resting face first, so start with a straight one.
They might say: “When I smile, make the sun come up”

**Names in it**
- `smile`: How big your smile is. 0 to 1. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.

**The smallest one that works**
```json
"colors": { "sun": "#FFC629" }
```
```glsl
vec3 effect(vec2 uv) {
  float up = mix(0.1, 0.75, smile);                                  // the sun's height: it comes up with the smile
  float far = away(uv, vec2(0.5, up));
  vec3 sky = mix(vec3(0.2, 0.25, 0.45), vec3(0.4, 0.75, 1.0), smile); // from evening to day
  sky = mix(sky, sun, fill(far - 0.3));                              // the sun, round
  return mix(sky, camera(uv), person(uv));                           // the player goes in front
}
```

**Where it goes wrong:** Asking for a smile that lasts, like 30 seconds. **What you see:** After about 15 seconds it fades by itself, because a face that's always smiling counts as a resting one. Ask for short smiles.
**Test it:** `check` smiles by itself. Compare the second picture, a straight face, with the fourth.
**Goes well with:** brows, copy, behind. **The one in the picture:** `everything/smile/`.

### brows: Raise your eyebrows
It sees your eyebrows go up. Hair or a hat over your eyebrows can hide them.
They might say: “When I raise my eyebrows, a rabbit lifts my hat and looks out”

**Names in it**
- `brows`: How far your eyebrows are up. 0 to 1. At rest: 0.
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.

**The smallest one that works**
```json
"pictures": { "hat": "🎩" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 at = fromFace(vec2(0.0, 0.8 + 0.5 * brows));    // above the hair, and higher when the eyebrows go up
  vec4 hat = stamp_hat(uv, at, faceWide * 1.2, tilt);  // as wide as the head, and it leans with it
  return mix(camera(uv), hat.rgb, hat.a);              // hat.a is 1 where the hat is
}
```

**Where it goes wrong:** Putting it at a fixed place, like `vec2(0.5, 0.8)`. **What you see:** It's right on your own head and floats next to everybody else's. Use `fromFace`.
**Test it:** `check` raises the eyebrows by itself. The hat has to sit on all three heads, and jump in the third picture.
**Goes well with:** stickers, blink, lasers. **The one in the picture:** `everything/brows/`.

### blink: Shut your eyes
It sees when your eyes are shut. For just one eye, use a wink.
They might say: “When I shut my eyes, make monsters peek out”

**Names in it**
- `blink`: How shut your eyes are, both together. 0 to 1. At rest: 0.
- `darkOn`: 0 to 1 while it’s true.

**The smallest one that works**
```json
"moments": { "dark": "blink > 0.6" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  return col * mix(1.0, 0.15, darkOn);   // darkOn goes from 0 to 1 when the eyes shut, and back when they open
}
```

**Where it goes wrong:** Testing only one eye, with `blinkLeft > 0.6`. **What you see:** A wink sets it off too. `blink` is both eyes together.
**Test it:** `check --show dark`. The first picture is just before, the others are the dark.
**Goes well with:** wink, ghosts, noises. **The one in the picture:** `everything/blink/`.

### wink: Wink
It sees which eye you shut. Some people can’t shut just one eye. A smile works for everyone.
They might say: “When I wink, turn day into night. Wink again, it's day”

**Names in it**
- `blinkLeft` `blinkRight`: How shut each eye is, by itself, for a wink. Left is the left of the screen. 0 to 1. At rest: 0.
- `eyeLeft` `eyeRight`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `left`: seconds since it last began, 1000 if it never has.
- `right`: seconds since it last began, 1000 if it never has.

**The smallest one that works**
```json
"moments": { "left": "blinkLeft > 0.6 and blinkRight < 0.4", "right": "blinkRight > 0.6 and blinkLeft < 0.4" },
"pictures": { "heart": "💖" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 from = left < right ? eyeLeft : eyeRight;                   // the eye that winked last. Left is the left of the screen
  float t = min(left, right);                                      // seconds since that wink
  vec4 p = stamp_heart(uv, from + vec2(0.0, t * 0.3), 0.25, 0.0);  // it starts at the eye and floats up
  return mix(col, p.rgb, p.a * smoothstep(1.5, 0.8, t));           // and it's gone after a second and a half
}
```

**Where it goes wrong:** Leaving out the other eye: `"left": "blinkLeft > 0.6"`. **What you see:** Every normal blink counts as a wink. Say that the other eye is open.
**Test it:** `check --show left`, then `check --show right`. The heart has to start at the eye that's shut.
**Goes well with:** blink, gaze, kiss. **The one in the picture:** `everything/wink/`.

### gaze: Move your eyes
It sees your eyes go left or right while your head stays still. Glasses or a dark room can make it jumpy.
They might say: “When I give side-eye, zoom in on my eyes like in a comic”

**Names in it**
- `look`: Where your eyes look, with your head still. -1 left to 1 right. At rest: 0.
- `faceAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  float side = 0.5 + look * 0.5;                        // look is -1 to 1, so this is 0, the left edge, to 1, the right
  float light = smoothstep(0.45, 0.1, away(uv, vec2(side, faceAt.y)));
  return camera(uv) * mix(0.2, 1.2, light);             // dark, but for a round light where they look
}
```

**Where it goes wrong:** Asking for a small movement, like `look > 0.2`. **What you see:** It flickers from side to side while they look straight at you. Ask for 0.5 or more.
**Test it:** `check` looks to the side by itself. The light has to move in the third picture. Then try it yourself, with your head still.
**Goes well with:** wink, turn, blink. **The one in the picture:** `everything/gaze/`.

### sky: Look up, look down
It sees your eyes go up or down while your head stays still. Come close. Shut eyes look the same as eyes that look down, so a blink counts as neither.
They might say: “When I look up, make it night. When I look down, make it the sea”

**Names in it**
- `lookUp`: Your eyes looking up, or down, with your head still. -1 down to 1 up. At rest: 0.
- `chinAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `"sounds"`: when, and which one.
- `hash(n)`: a number from 0 to 1 that looks like chance, but is always the same for the same `n`.

**The smallest one that works**
```json
"moments": { "low": "lookUp < -0.5" },
"sounds": { "low": "whoosh" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  float up = smoothstep(0.2, 0.9, lookUp), down = smoothstep(0.2, 0.9, -lookUp);   // each is 0 to 1. Straight ahead, both are 0
  vec3 night = vec3(0.03, 0.04, 0.16) + step(0.985, hash(floor(uv * vec2(50.0, 89.0))));   // dark blue, and a few small white squares
  col = mix(col, night, up * (1.0 - person(uv)));                    // eyes up: night, behind them
  if (uv.y < down * chinAt.y) col *= vec3(0.3, 0.75, 0.95);          // eyes down: blue water, up to the chin
  return col;
}
```

**Where it goes wrong:** Asking them to look down for a long time. **What you see:** They can't see what happens, because they aren't looking at the screen. Keep it short, and give it a sound, like `low` here.
**Test it:** `check --show low` for the water. Then try both yourself with your face close: from far away eyes are too small to read.
**Goes well with:** gaze, nod, blink. **The one in the picture:** `everything/sky/`.

### kiss: Blow a kiss
It sees your lips push out. Saying “ooh” looks the same.
They might say: “When I blow a kiss, stick it on the screen”

**Names in it**
- `kiss`: How far your lips push out. 0 to 1. At rest: 0.
- `mouthAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `lips`: that part of the face. 0 to 1.
- `mwah`: seconds since it last began, 1000 if it never has.

**The smallest one that works**
```json
"moments": { "mwah": "kiss > 0.5" },
"pictures": { "lips": "💋" }
```
```glsl
vec3 effect(vec2 uv) {
  float t = mwah;                                                // seconds since the last kiss
  vec2 at = mix(mouthAt, vec2(0.5, 0.75), 1.0 - exp(-t * 4.0));  // from the lips to the middle, fast and then slow
  vec4 p = stamp_lips(uv, at, 0.1 + 0.5 * min(t, 1.0), 0.2);     // it gets bigger as it comes
  return mix(camera(uv), p.rgb, p.a * smoothstep(3.0, 2.0, t));  // it fades after two seconds
}
```

**Where it goes wrong:** Using `kiss` together with `mouth > 0.3`. **What you see:** It never goes off: `kiss` is 0 while the mouth is open.
**Test it:** `check --show mwah`. The lips have to leave from the mouth.
**Goes well with:** wink, smile, stamps. **The one in the picture:** `everything/kiss/`.

### stickers: Wear something
Put a hat, glasses or a mustache on your face. They stay on when you move. Any emoji works, and so does your own picture.
They might say: “Make me a cowboy: hat, sunglasses and a big mustache”

**Names in it**
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `noseAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.

**The smallest one that works**
```json
"pictures": { "hat": "🎩", "shades": "🕶️", "nose": "🔴" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }                       // a sticker on top of what's there

vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  col = put(col, stamp_hat(uv, fromFace(vec2(0.0, 0.85)), faceWide * 1.3, tilt)); // above the hair
  col = put(col, stamp_shades(uv, fromFace(vec2(0.0, 0.0)), faceWide * 1.1, tilt)); // on the eyes
  col = put(col, stamp_nose(uv, noseAt, faceWide * 0.3, 0.0));                    // on the tip of the nose
  return col;
}
```

**Where it goes wrong:** A size in plain numbers, like `0.4`. **What you see:** It fits you, and it's far too big on somebody who sits further back. Use `faceWide * 1.1`.
**Test it:** `check`. Look at the second person, who sits further away, and the third, who leans over. Everything has to stay on.
**Goes well with:** brows, tilt, hat. **The one in the picture:** `everything/stickers/`.

### paint: Paint your face
It finds your lips, your eyes, your skin and the inside of your mouth.
They might say: “Paint a pink stripe on my cheeks and make my mouth gold”

**Names in it**
- `faceArea` `insideMouth`: that part of the face. 0 to 1.
- `onFace(uv)`: the other way round: where this spot is, seen from between the eyes, in face widths.

**The smallest one that works**
```json
"colors": { "pink": "#FF4FA3" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 q = onFace(uv);                                         // this spot, measured from between the eyes in face widths
  float stripe = smoothstep(0.05, 0.03, abs(q.y + 0.2)) * smoothstep(0.1, 0.15, abs(q.x)); // on both cheeks, not the nose
  col = mix(col, pink, stripe * faceArea(uv) * 0.8);           // only where there's face, and a little see-through
  return mix(col, vec3(1.0, 0.8, 0.2), insideMouth(uv));       // gold inside the mouth
}
```

**Where it goes wrong:** Painting all of it with a color that covers everything: `mix(col, pink, faceArea(uv))`. **What you see:** The face is a flat patch with no eyes or nose. Keep the paint at 0.8 or less, or multiply: `col * pink`.
**Test it:** `check`, and look at the three faces close up. Paint is never allowed to make skin lighter or darker "for the better".
**Goes well with:** stickers, colors, open. **The one in the picture:** `everything/paint/`.

### open: Count it
It can count how many times you do something. You name the moment. This one is called roar.
They might say: “Count how many times I open my mouth”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `roar`: seconds since it last began, 1000 if it never has.
- `roarCount`: how many times so far.

**The smallest one that works**
```json
"moments": { "roar": "mouth > 0.45" }
```
```glsl
vec3 effect(vec2 uv) {
  float bump = 0.3 + 0.1 * exp(-roar * 8.0);                            // big right after it happens, then back
  vec4 n = number(uv, roarCount, vec2(0.5, 0.85), bump, vec3(1.0));     // roarCount: how many times so far
  return mix(camera(uv), n.rgb, n.a);
}
```

**Where it goes wrong:** Counting in `effect.glsl`, with a variable of your own. **What you see:** The number stays at 0 or 1. Nothing you make there is kept for the next picture. Let a moment count.
**Test it:** `check --show roar`. The number goes up by one, once.
**Goes well with:** copy, sixseven, munch. **The one in the picture:** `everything/open/`.

### copy: Copy the face
It asks for a face, and you score when you make it. Points can come from doing something. Nothing has to be caught.
They might say: “A monster makes a face. One point each time I copy it”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `smile`: How big your smile is. 0 to 1. At rest: 0.
- `score`: Points so far. 0 and up. At rest: 0.
- `ask`: seconds since it last began, 1000 if it never has.
- `askLuck`: a new random number, 0 to 1, each time it begins.
- `grin`: seconds since it last began, 1000 if it never has.
- `gape`: seconds since it last began, 1000 if it never has.
- `"every 2"`: a moment that comes by itself: at the start of each round, and then every 2 seconds, on both phones at once.
- `"points"`: what one is worth. Under 0 takes points away.
- `"round"`: how many seconds it lasts.

**The smallest one that works**
```json
"moments": {
  "ask": "every 3",
  "grin": "askLuck < 0.5 and smile > 0.6 and grin > ask",
  "gape": "askLuck > 0.5 and mouth > 0.6 and gape > ask"
},
"points": { "grin": 1, "gape": 1 },
"pictures": { "face": ["😁", "😮"] },
"round": 20
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  float which = step(0.5, askLuck);                                      // 0 or 1: the same half as in the moments
  vec4 p = stamp_face(uv, vec2(0.5, 0.82), 0.35, 0.0, which);            // the face to make
  col = mix(col, p.rgb, p.a);
  vec4 n = number(uv, score, vec2(0.15, 0.93), 0.15, vec3(1.0));
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Leaving out `grin > ask`. **What you see:** One question gives points again and again. `grin > ask` means the last right answer was before this question, so each one counts once.
**Test it:** `check`, and read "Moments that went off": both faces have to be in it. If one isn't, its half of `askLuck` is wrong.
**Goes well with:** open, streak, timer. **The one in the picture:** `everything/copy/`.

## Your head

### turn: Look left and right
It sees which way your head is turned, and how far. Turn too far and it can’t see your face.
They might say: “Give my eyes headlights that shine where I look”

**Names in it**
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right. At rest: about 0.
- `eyeLeft` `eyeRight`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.

**The smallest one that works**
```json
"colors": { "beam": "#FFF3B0" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 eye = (eyeLeft + eyeRight) * 0.5;               // between the eyes
  vec2 q = wide(uv) - wide(eye);
  float way = sign(turn);                              // -1 to the left of the screen, 1 to the right
  float along = q.x * way;                             // how far out along the beam this spot is
  float light = smoothstep(0.1, 0.0, abs(q.y) - along * 0.3) * step(0.0, along) * abs(turn);
  return camera(uv) * (1.0 - 0.5 * abs(turn)) + beam * light * 0.8;
}
```

**Where it goes wrong:** Asking for a big turn, like `turn > 0.95`. **What you see:** It hardly ever goes off, and then the face is lost. 0.5 is a clear look to the side, and they can still see the screen.
**Test it:** `check` turns the head by itself. The beam has to be there in the third picture and gone in the second.
**Goes well with:** gaze, tilt, place. **The one in the picture:** `everything/turn/`.

### nod: Nod
It sees your head go up or down. Down is over 0 and up is under 0. Hold it a while, and it takes that as straight ahead.
They might say: “When I nod, I head the ball into the goal”

**Names in it**
- `nod`: Looking down, or up. -1 up to 1 down. At rest: 0.
- `yes`: seconds since it last began, 1000 if it never has.

**The smallest one that works**
```json
"moments": { "yes": "nod > 0.5" },
"pictures": { "said": "YES!" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = stamp_said(uv, vec2(0.5, 0.82), 0.5 + 0.2 * exp(-yes * 8.0), 0.0);  // it bumps when it comes
  return mix(camera(uv), p.rgb, p.a * smoothstep(1.2, 0.8, yes));              // and goes after a second
}
```

**Where it goes wrong:** Waiting for a nod that's held: `"yes": "nod > 0.5"` and then counting how long. **What you see:** After about 8 seconds of looking down it stops, because that's now straight ahead. Use the moment it begins.
**Test it:** `check --show yes`.
**Goes well with:** turn, tilt, clap. **The one in the picture:** `everything/nod/`.

### tilt: Tilt your head
It sees which way your head leans, and how far.
They might say: “When I tilt my head, tip the sea and slide the boat”

**Names in it**
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `rot(angle)`: turns a place: `rot(0.5) * p`.

**The smallest one that works**
```json
"pictures": { "boat": "⛵" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 q = rot(-tilt) * (wide(uv) - vec2(0.0, -0.45));   // the whole sea turns with the head
  float water = q.y + 0.02 * sin(q.x * 20.0 + time * 3.0); // under 0 is water. The top of it has waves
  vec3 col = mix(camera(uv), vec3(0.1, 0.45, 0.8), 0.75 * step(water, 0.0));
  float x = clamp(-tilt * 0.8, -0.35, 0.35);             // the boat slides to the low side
  vec2 at = unwide(rot(tilt) * vec2(x, 0.05) + vec2(0.0, -0.45));
  vec4 p = stamp_boat(uv, at, 0.25, tilt);
  return mix(col, p.rgb, p.a);
}
```

**Where it goes wrong:** Getting the side wrong. `tilt` is over 0 when the head leans to the left of the screen. **What you see:** Everything rolls uphill. Put a minus in front: `-tilt`.
**Test it:** `check`, and look at the third person, who leans over. The boat has to be on the low side.
**Goes well with:** turn, stickers, wings. **The one in the picture:** `everything/tilt/`.

### near: Come closer
It sees how close you are. Test it where people will play. A phone is held closer than a laptop.
They might say: “When I come too close, turn red and say TOO CLOSE!”

**Names in it**
- `near`: How near your face is. 0 far to 1 right up close. At rest: about 0.4.
- `closeOn`: 0 to 1 while it’s true.
- `luma(c)`: how light a color is, 0 to 1.

**The smallest one that works**
```json
"moments": { "close": "near > 0.7" },
"pictures": { "stop": "TOO CLOSE!" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  col = mix(col, vec3(1.0, 0.1, 0.1) * luma(col) * 1.5, closeOn);   // the picture in red, while they're too close
  vec4 p = stamp_stop(uv, vec2(0.5, 0.85), 0.8, 0.0);
  return mix(col, p.rgb, p.a * closeOn);
}
```

**Where it goes wrong:** A number that only fits your own table. **What you see:** On a phone it's always on, on a laptop never. Somebody at rest is about 0.4: use 0.7 for close and 0.25 for far.
**Test it:** `check --show close`. Then try it on the thing people will use.
**Goes well with:** tilt, gone, blurry. **The one in the picture:** `everything/near/`.

### place: Move your head around
Anything can follow your head around. Your eyes, nose, mouth and chin have their own spots.
They might say: “Follow my head with a spotlight”

**Names in it**
- `faceAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  float far = away(uv, faceAt);                      // how far this spot is from the middle of the face
  float light = smoothstep(0.45, 0.3, far);          // 1 inside the spotlight, 0 outside, with a soft edge
  return camera(uv) * mix(0.15, 1.1, light);
}
```

**Where it goes wrong:** Measuring with `length(uv - faceAt)`. **What you see:** The light is an egg, taller than wide, because the screen is. `away` gives a circle.
**Test it:** `check`. On all three people the light has to be on the face.
**Goes well with:** dots, near, gone. **The one in the picture:** `everything/place/`.

### gone: Leave the picture
It sees when nobody’s there. A hand over your face counts as gone too.
They might say: “When I leave, turn off the lights and look for me”

**Names in it**
- `faceSeen`: 1 while it sees a face, 0 when nobody’s there. 0 or 1. At rest: 1 with somebody there.
- `leftOn`: 0 to 1 while it’s true.

**The smallest one that works**
```json
"moments": { "left": "faceSeen < 0.5", "back": "faceSeen > 0.5" },
"pictures": { "where": "WHERE ARE YOU?" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv) * mix(1.0, 0.1, leftOn);                 // lights out while nobody's there
  vec4 p = stamp_where(uv, vec2(0.5, 0.6), 0.9, 0.0);
  return mix(col, p.rgb, p.a * leftOn);
}
```

**Where it goes wrong:** Drawing something at `mouthAt` or `faceAt` without looking at `faceSeen`. **What you see:** It hangs in the air where the face was last. Multiply by `faceSeen`, and it goes when they do.
**Test it:** `check --show left`.
**Goes well with:** near, place, invisible. **The one in the picture:** `everything/gone/`.

### dots: Find every spot
These are the places it can find on you. You can put anything on any of them. With a second hand up there’s also hand2 and tip2.
They might say: “Put a dot on my nose, and keep it there”

**Names in it**
- `eyeLeft` `eyeRight` `noseAt` `mouthAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.

**The smallest one that works**
```json
"colors": { "yellow": "#FFD93D" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 spots[4] = vec2[4](eyeLeft, eyeRight, noseAt, mouthAt);          // any of the places on the face
  for (int i = 0; i < 4; i++) col = mix(col, yellow, fill(away(uv, spots[i]) - 0.02)); // a dot of 0.02 on each
  return col;
}
```

**Where it goes wrong:** Mixing up the two ways to say where. `vec2(0.5, 0.8)` is a spot on the screen, and `vec2(0.0, 0.8)` in `fromFace` is a spot on the head. **What you see:** It sits in the wrong corner, or outside the picture. Places like `noseAt` are always spots on the screen.
**Test it:** `check`. All the dots have to be in the right place on three different faces.
**Goes well with:** stickers, place, numbers. **The one in the picture:** `everything/dots/`.

### numbers: See every number
Watch what it sees and hears, live. Tap for the next ones. Good for finding out why something won’t go off.
They might say: “Show me every number you can see and hear, as bars”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.

**The smallest one that works**
```json
"moments": { "seen": "mouth > 0.45" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 q = uv - vec2(0.1, 0.9);                                          // the left end of the bar
  float inside = step(0.0, q.x) * step(q.x, 0.8) * step(abs(q.y), 0.02);
  float full = step(q.x, 0.8 * mouth);                                   // put any number here, to see what it does
  return mix(col, mix(vec3(0.1), vec3(1.0, 0.7, 0.2), full), inside);
}
```

**Where it goes wrong:** Guessing which number is too low. **What you see:** A moment won't go off, and you keep changing things. Draw a bar of the number, and look at how far it goes when they really do it.
**Test it:** Open it in the browser and move: `node valid-game-sdk.mjs`. `check` uses sample people, so it can't show what your own face does.
**Goes well with:** hears, dots, open. **The one in the picture:** `everything/numbers/`.

## Your hands

### magic: Hold up a hand
Anything can follow your hand around. It can’t see your hand when it’s out of the picture.
They might say: “Put a ball of light in my hand”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```json
"colors": { "light": "#7DF9FF" }
```
```glsl
vec3 effect(vec2 uv) {
  float far = away(uv, hand1);                                  // hand1 is the middle of the palm
  float ball = glow(far - 0.05, 0.06) * hand1Seen;              // hand1Seen is 0 with no hand up, so then there's no light
  return camera(uv) * (1.0 - 0.4 * hand1Seen) + light * ball * 1.5;
}
```

**Where it goes wrong:** Leaving out `hand1Seen`. **What you see:** The ball hangs where the hand was last, or in a corner before there ever was one.
**Test it:** `check` holds up a hand by itself. Nothing in the second picture, a light in the palm in the third.
**Goes well with:** hands, pinch, fist. **The one in the picture:** `everything/magic/`.

### fingerpaint: Point with a finger
It follows the tip of your pointing finger. It leaves out part of the line if you go very fast.
They might say: “Let me draw in neon with my finger, on a wall at night”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `tip1`: Where the tip of the pointing finger is. 0 to 1 across, 0 to 1 up.
- `tip1Last`: Where that fingertip was a moment ago. Draw a line between the two. 0 to 1 across, 0 to 1 up.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"steps"`: a picture that remembers itself. It has its own file.
- `was(uv)`: in a step: what it held a moment ago.
- `step_name(uv)`: what a step holds.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"steps": { "ink": { "file": "ink.glsl", "size": 0.5 } },
"colors": { "pen": "#FF4FA3" }
```
```glsl
vec3 effect(vec2 uv) {
  float line = step_ink(uv).r;                   // what the step has kept: 1 where they've drawn
  return mix(camera(uv), pen, line);
}
```
```glsl ink.glsl
vec4 effect(vec2 uv) {
  float d = segment(wide(uv), wide(tip1Last), wide(tip1));  // from where the finger was to where it is now
  float now = fill(d - 0.012) * hand1Seen;                  // only while there's a hand
  return vec4(max(was(uv).r, now), 0.0, 0.0, 1.0);          // was() is what's there already. Keep the most of the two
}
```

**Where it goes wrong:** Drawing a dot at `tip1` instead of a line from `tip1Last`. **What you see:** A row of dots with gaps when the finger goes fast.
**Test it:** `check`, and look from left to right: the line has to get longer and stay there.
**Goes well with:** frost, trail, magic. **The one in the picture:** `everything/fingerpaint/`.

### fingers: Count fingers
It counts the fingers you’re holding up. Your thumb counts. Face your palm to the camera.
They might say: “If I hold up five fingers, make five of me”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up.
- `open1`: How many fingers are up, out of five. 0 is a fist, 0.4 is two, 1 is all of them. 0 to 1, in fifths. At rest: 0.

**The smallest one that works**
```json
"moments": { "five": "open1 > 0.9", "two": "open1 > 0.3 and open1 < 0.5" }
```
```glsl
vec3 effect(vec2 uv) {
  float n = floor(open1 * 5.0 + 0.5) * hand1Seen;                          // open1 goes in fifths, so this is 0 to 5
  vec4 p = number(uv, n, hand1 + vec2(0.0, 0.2), 0.3, vec3(1.0, 0.85, 0.2)); // the number, above the hand
  return mix(camera(uv), p.rgb, p.a * hand1Seen);
}
```

**Where it goes wrong:** Asking for exactly two: `open1 == 0.4`. **What you see:** It never goes off. Ask for a little below and a little above: `open1 > 0.3 and open1 < 0.5`.
**Test it:** `check --show five` and `check --show two`.
**Goes well with:** sign, thumbs, copies. **The one in the picture:** `everything/fingers/`.

### sign: Hand signs
It sees each finger by itself, so you can make up your own signs. Hold your hand up straight. The ring finger is the hardest one to see.
They might say: “Flowers when I do a peace sign, lightning for rock horns”

**Names in it**
- `hand1`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up.
- `point1` `middle1` `ring1` `little1`: Which fingers are up, each by itself. 0 or 1. At rest: 0.
- `peaceOn`: 0 to 1 while it’s true.
- `rockOn`: 0 to 1 while it’s true.

**The smallest one that works**
```json
"moments": {
  "peace": "point1 > 0.5 and middle1 > 0.5 and ring1 < 0.5 and little1 < 0.5",
  "rock": "point1 > 0.5 and middle1 < 0.5 and little1 > 0.5"
},
"pictures": { "flower": "🌼", "bolt": "⚡" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 a = stamp_flower(uv, hand1 + vec2(0.0, 0.2), 0.4, time);   // one picture for each sign, above the hand
  vec4 b = stamp_bolt(uv, hand1 + vec2(0.0, 0.2), 0.4, 0.0);
  vec3 col = mix(camera(uv), a.rgb, a.a * peaceOn);               // peaceOn is 1 while they make it
  return mix(col, b.rgb, b.a * rockOn);
}
```

**Where it goes wrong:** Only saying which fingers are up: `"peace": "point1 > 0.5 and middle1 > 0.5"`. **What you see:** An open hand counts as well. Also say which ones are down.
**Test it:** `check --show peace`, then `check --show rock`.
**Goes well with:** fingers, thumbs, both. **The one in the picture:** `everything/sign/`.

### thumbs: Thumbs up
It sees a thumbs up. A thumb out to the side doesn’t count.
They might say: “A thumbs up turns the room green and says NICE!”

**Names in it**
- `thumbsUp1`: A thumbs up: the thumb straight up, the other fingers folded. 0 to 1. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `yesOn`: 0 to 1 while it’s true.
- `luma(c)`: how light a color is, 0 to 1.

**The smallest one that works**
```json
"moments": { "yes": "thumbsUp1 > 0.5" },
"pictures": { "nice": "NICE!" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  col = mix(col, vec3(0.2, 0.9, 0.4) * luma(col) * 1.4, yesOn * (1.0 - person(uv)));  // the room goes green, not them
  vec4 p = stamp_nice(uv, vec2(0.5, 0.85), 0.7, 0.0);
  return mix(col, p.rgb, p.a * yesOn);
}
```

**Where it goes wrong:** Using `thumb1 > 0.5` for a thumbs up. **What you see:** An open hand sets it off, because its thumb is out too. `thumbsUp1` also looks at the other fingers.
**Test it:** `check --show yes`.
**Goes well with:** sign, fingers, copy. **The one in the picture:** `everything/thumbs/`.

### pinch: Pinch
It sees your thumb and finger touch. A fist isn’t a pinch. The pointing finger has to reach out.
They might say: “A tiny knight stands on a wall. I pinch to pick him up”

**Names in it**
- `tip1`: Where the tip of the pointing finger is. 0 to 1 across, 0 to 1 up.
- `pinch1`: How close the thumb is to the pointing finger’s tip. 0 apart to 1 touching. At rest: 0.
- `pinchedOn`: 0 to 1 while it’s true.
- `hash(n)`: a number from 0 to 1 that looks like chance, but is always the same for the same `n`.
- `hsv(h, s, v)`: a color of the rainbow. `h` goes round from 0 to 1.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.

**The smallest one that works**
```json
"moments": { "pinched": "pinch1 > 0.7" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  for (int i = 0; i < 30; i++) {                                           // 30 bits of glitter
    float n = float(i), age = fract(time * 0.9 + hash(n));                 // each starts again and again, at another moment
    vec2 at = tip1 + vec2((hash(n + 9.0) - 0.5) * age * 0.5, -age * age * 0.5);  // from the fingertip, out and down
    col = mix(col, hsv(hash(n + 2.0), 0.6, 1.0), fill(away(uv, at) - 0.012) * pinchedOn);
  }
  return col;
}
```

**Where it goes wrong:** Expecting a fist to be a pinch. **What you see:** Nothing comes when all the fingers are shut. The pointing finger has to reach out and touch the thumb.
**Test it:** `check --show pinched`. The glitter has to come from between the fingers, and fall.
**Goes well with:** magic, mouthful, fist. **The one in the picture:** `everything/pinch/`.

### fist: Make a fist
It can tell a fist from an open hand.
They might say: “When I make a fist, charge up. When I open it, blast”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up.
- `open1`: How many fingers are up, out of five. 0 is a fist, 0.4 is two, 1 is all of them. 0 to 1, in fifths. At rest: 0.
- `shutOn`: 0 to 1 while it’s true.
- `blast`: seconds since it last began, 1000 if it never has.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```json
"moments": { "shut": "open1 < 0.1 and hand1Seen > 0.5", "blast": "open1 > 0.6 and hand1Seen > 0.5" },
"colors": { "power": "#8A5CFF" }
```
```glsl
vec3 effect(vec2 uv) {
  float far = away(uv, hand1);
  float charge = glow(far, 0.12) * shutOn;                                      // a ball that glows in the fist
  float ring = smoothstep(0.08, 0.0, abs(far - blast * 1.5)) * smoothstep(0.8, 0.0, blast); // and a ring that flies out
  return camera(uv) * (1.0 - 0.4 * shutOn) + power * (charge * 1.5 + ring * 2.0);
}
```

**Where it goes wrong:** Leaving out `hand1Seen`: `"shut": "open1 < 0.1"`. **What you see:** It's always on, because `open1` is 0 with no hand there at all.
**Test it:** `check --show shut`, then `check --show blast`.
**Goes well with:** magic, hands, pinch. **The one in the picture:** `everything/fist/`.

### hands: Use two hands
It can follow both your hands at once. One hand is always hand1, whichever it is. Two is the most.
They might say: “Make lightning jump between my hands”

**Names in it**
- `hand1Seen` `hand2Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1` `hand2`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up.
- `noise(p)`: smooth bumps, from 0 to 1.
- `glow(d, size)`: a soft light around a shape.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"colors": { "bolt": "#9AE6FF" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 p = wide(uv) + 0.06 * (noise(uv * 9.0 + time * 12.0) - 0.5);   // shake the spot a bit, so the line is jagged
  float d = segment(p, wide(hand1), wide(hand2));                    // how far from the line between the two hands
  float both = hand1Seen * hand2Seen;                                // 1 only with two hands up
  return camera(uv) * (1.0 - 0.4 * both) + bolt * glow(d, 0.02) * 2.0 * both;
}
```

**Where it goes wrong:** Thinking `hand1` is always the right hand. **What you see:** Things jump from one hand to the other. With both up, `hand1` is the one on the left of the screen. With one up, it's `hand1`, whichever it is.
**Test it:** `check` only holds up one hand here, so try this one yourself, with two. It does hold up two for a moment that compares them, like `"hand1.y > hand2.y"`.
**Goes well with:** magic, sixseven, bones. **The one in the picture:** `everything/hands/`.

### sixseven: One hand higher
It sees which of your hands is higher. .x is how far across a place is, and .y is how far up.
They might say: “One hand up, then the other. A point for every swap”

**Names in it**
- `hand1` `hand2`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up.
- `score`: Points so far. 0 and up. At rest: 0.
- `left`: seconds since it last began, 1000 if it never has.
- `right`: seconds since it last began, 1000 if it never has.
- `"points"`: what one is worth. Under 0 takes points away.
- `"round"`: how many seconds it lasts.

**The smallest one that works**
```json
"moments": { "left": "hand1.y > hand2.y", "right": "hand2.y > hand1.y" },
"points": { "left": 1, "right": 1 },
"round": 15
```
```glsl
vec3 effect(vec2 uv) {
  float bump = 0.25 + 0.1 * exp(-min(left, right) * 8.0);              // bigger for a moment after each swap
  vec4 n = number(uv, score, vec2(0.5, 0.88), bump, vec3(1.0));
  return mix(camera(uv), n.rgb, n.a);
}
```

**Where it goes wrong:** Asking for one hand to be high, like `hand1.y > 0.6`. **What you see:** It works for some people and not for others: it depends on where they sit. Compare the two hands with each other.
**Test it:** `check`, and look at the points the best of the three got. 0 means a moment waits for something that can't happen.
**Goes well with:** hands, timer, open. **The one in the picture:** `everything/sixseven/`.

### frost: Wipe it away
What your hand does can stay there. was() is what this step held a moment ago. It’s how a game remembers.
They might say: “Fog up the screen, and let me wipe it with my hand”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. 0 to 1 across, 0 to 1 up.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"steps"`: a picture that remembers itself. It has its own file.
- `cameraSoft(uv, how)`: the camera, blurred. 0 is sharp, 1 is very soft.
- `was(uv)`: in a step: what it held a moment ago.
- `step_name(uv)`: what a step holds.

**The smallest one that works**
```json
"steps": { "wiped": { "file": "wiped.glsl", "size": 0.5 } }
```
```glsl
vec3 effect(vec2 uv) {
  float clear = step_wiped(uv).r;                               // 1 where the hand has been
  vec3 fog = cameraSoft(uv, 0.7) * 0.5 + 0.45;                  // blurred and pale
  return mix(fog, camera(uv), clear);
}
```
```glsl wiped.glsl
vec4 effect(vec2 uv) {
  float now = smoothstep(0.16, 0.1, away(uv, hand1)) * hand1Seen;   // under the hand it's clear
  float kept = max(was(uv).r - dt * 0.05, now);                     // what was clear stays, and fogs up again slowly
  return vec4(kept, 0.0, 0.0, 1.0);
}
```

**Where it goes wrong:** Trying to remember it in `effect.glsl`. **What you see:** Only the spot under the hand is clear, and it closes again right behind it. What has to stay needs a step.
**Test it:** `check`, from left to right: more and more is clear.
**Goes well with:** fingerpaint, blurry, magic. **The one in the picture:** `everything/frost/`.

### both: Two things at once
It can wait until you do both. Write “and” between them.
They might say: “When I hold up a hand and shout, power me up”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `halo`: the same shape, soft and wide. For a light around you. 0 to 1.
- `loud`: How loud it is, next to the loudest it has heard lately. 0 to 1. At rest: near 0.
- `powerOn`: 0 to 1 while it’s true.

**The smallest one that works**
```json
"moments": { "power": "hand1Seen > 0.5 and loud > 0.6" },
"colors": { "gold": "#FFC629" }
```
```glsl
vec3 effect(vec2 uv) {
  float rim = halo(uv) * (1.0 - person(uv));              // the soft edge around them
  vec3 col = camera(uv) * (1.0 - 0.5 * powerOn);          // darker, so the light shows
  return col + gold * rim * 2.0 * powerOn;
}
```

**Where it goes wrong:** Writing “or”: `"power": "hand1Seen > 0.5 or loud > 0.6"`. **What you see:** `check` says it can't read the moment. There's only “and”. For one or the other, make two moments.
**Test it:** `check --show power`.
**Goes well with:** shout, magic, sign. **The one in the picture:** `everything/both/`.

## Your arms

### arms: Put your arms up
It sees how high each arm is, left and right. Sit back a little. It has to see your shoulders.
They might say: “When I put both arms up, set off fireworks”

**Names in it**
- `armLeft` `armRight`: How far up that arm is. Left is the left of the screen. 0 down, 0.5 straight out, 1 straight up. At rest: 0.
- `up`: seconds since it last began, 1000 if it never has.
- `upOn`: 0 to 1 while it’s true.
- `hsv(h, s, v)`: a color of the rainbow. `h` goes round from 0 to 1.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```json
"moments": { "up": "armLeft > 0.75 and armRight > 0.75" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv) * (1.0 - 0.4 * upOn);
  for (int i = 0; i < 24; i++) {                                               // 24 sparks
    float a = float(i) / 24.0 * TAU, far = (1.0 - exp(-up * 3.0)) * 0.5;       // out in a ring, fast and then slow
    vec2 at = vec2(cos(a), sin(a)) * far + vec2(0.0, 0.5 - up * up * 0.15);    // and they sink
    col += hsv(float(i) / 24.0, 0.7, 1.0) * glow(length(wide(uv) - at) - 0.005, 0.012) * smoothstep(1.8, 0.6, up);
  }
  return col;
}
```

**Where it goes wrong:** Testing it while you sit right in front of the camera. **What you see:** Nothing happens. It needs to see the shoulders, so an arm it can't see counts as 0.
**Test it:** `check --show up`. Then step back and try it yourself.
**Goes well with:** wings, bones, sixseven. **The one in the picture:** `everything/arms/`.

### wings: Arms out like wings
It sees when both arms are straight out. Stand well back. The picture is narrow, so your arms need the room.
They might say: “When I put my arms out, give me huge wings and fly me up”

**Names in it**
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `armsOut`: Both arms straight out to the sides, like wings. 0 to 1. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `flyOn`: 0 to 1 while it’s true.

**The smallest one that works**
```json
"moments": { "fly": "armsOut > 0.6" },
"pictures": { "wing": "🪽" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  float open = flyOn * (1.0 + 0.1 * sin(time * 8.0));                       // they open, and flap a little
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1.0 : 1.0;                                       // the left one, then the right one
    vec2 at = fromFace(vec2(side * 2.1, -1.0));                             // behind each shoulder
    vec2 q = wide(uv) - wide(at);
    vec4 p = stamp_wing(vec2(q.x * -side, q.y / TALL) + 0.5, vec2(0.5), max(faceWide * 3.6 * open, 0.01), 0.0); // the right one is the left one, mirrored
    col = mix(col, p.rgb, p.a * (1.0 - person(uv)) * flyOn);                // behind the player
  }
  return col;
}
```

**Where it goes wrong:** Asking for arms all the way out with `armsOut > 0.95`. **What you see:** It only works for somebody who stands far back. 0.6 is enough.
**Test it:** `check --show fly`.
**Goes well with:** arms, bones, behind. **The one in the picture:** `everything/wings/`.

### bones: Follow your arms
It finds your shoulders, elbows and wrists. Each one also says if it can see it right now. Check that first, like this does.
They might say: “Show my arm bones, like an X-ray”

**Names in it**
- `shoulderLeft` `shoulderRight` `elbowLeft` `elbowRight` `wristLeft` `wristRight`: Where each one is on the screen. 0 to 1 across, 0 to 1 up.
- `shoulderLeftSeen` `shoulderRightSeen` `elbowLeftSeen` `elbowRightSeen` `wristLeftSeen` `wristRightSeen`: 1 while it’s sure where that one is. 0 or 1. At rest: 0.
- `luma(c)`: how light a color is, 0 to 1.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.
- `glow(d, size)`: a soft light around a shape.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"colors": { "bone": "#E6F4FF" }
```
```glsl
vec3 draw(vec3 col, vec2 uv, vec2 a, vec2 b, float seen) {          // one bone, only if both ends are seen
  float d = min(segment(wide(uv), wide(a), wide(b)) - 0.008, min(away(uv, a), away(uv, b)) - 0.016);   // a line, with a round end on both sides
  return mix(col, bone, (fill(d) + 0.5 * glow(d, 0.01)) * seen);
}
vec3 effect(vec2 uv) {
  vec3 col = vec3(0.1, 0.2, 0.35) * (0.4 + luma(camera(uv)));       // dark blue, like an X-ray
  col = draw(col, uv, shoulderLeft, elbowLeft, shoulderLeftSeen * elbowLeftSeen);
  col = draw(col, uv, elbowLeft, wristLeft, elbowLeftSeen * wristLeftSeen);
  col = draw(col, uv, shoulderRight, elbowRight, shoulderRightSeen * elbowRightSeen);
  return draw(col, uv, elbowRight, wristRight, elbowRightSeen * wristRightSeen);
}
```

**Where it goes wrong:** Drawing a bone without asking if both ends are seen. **What you see:** Lines shoot off to a corner when an arm leaves the picture.
**Test it:** `check`. The bones have to lie along the arms, on all three.
**Goes well with:** arms, wings, hands. **The one in the picture:** `everything/bones/`.

## Your legs

### lava: The floor is lava
It sees both your feet leave the floor. Put the phone down and stand well back. Until it can see your feet, Valid says so on the screen.
They might say: “The floor is lava. A wave of it comes and I have to jump over it”

**Names in it**
- `jump`: How high you’ve jumped. 0 on the floor to 1 for a big jump. At rest: 0.
- `hopCount`: how many times so far.
- `"sounds"`: when, and which one.
- `noise(p)`: smooth bumps, from 0 to 1.

**The smallest one that works**
```json
"moments": { "hop": "jump > 0.35" },
"sounds": { "hop": "pop" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  float top = 0.07 + 0.01 * sin(uv.x * 20.0 + time * 4.0);           // where the lava ends. It moves a little
  col += vec3(1.0, 0.4, 0.1) * exp(-max(uv.y - top, 0.0) * 12.0) * (1.0 - 0.7 * jump);   // its light, weaker while they're in the air
  if (uv.y < top) col = mix(vec3(1.0, 0.25, 0.0), vec3(1.0, 0.8, 0.2), noise(uv * 14.0 + time));
  vec4 n = number(uv, hopCount, vec2(0.5, 0.92), 0.2, vec3(1.0));    // how many jumps so far
  return mix(col, n.rgb, n.a);
}
```

**Standing back.** With any of the leg names in it, a round only starts once both feet are in the picture. Until then Valid writes “Stand back so we can see your feet” over it. After 12 seconds it starts anyway.

**Where it goes wrong:** Making them jump with the phone in their hand, or walk up to it. **What you see:** `jump` stays 0. It needs both feet, so the phone has to lean on something.
**Test it:** `check --show hop`. Then lean the phone on something, stand back and jump on the spot.
**Goes well with:** charge, flamingo, place. **The one in the picture:** `everything/lava/`.

### charge: Squat to charge up
It sees how far down you are, with your knees bent. It needs a moment to see how tall you stand, so don’t begin with a squat.
They might say: “When I squat, power builds up. When I stand up, it blasts out”

**Names in it**
- `faceAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `squat`: How far down you are, with your knees bent. 0 standing to 1 all the way down. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `halo`: the same shape, soft and wide. For a light around you. 0 to 1.
- `low`: seconds since it last began, 1000 if it never has.
- `blast`: seconds since it last began, 1000 if it never has.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```json
"moments": { "low": "squat > 0.6", "blast": "squat < 0.3 and low < 5" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 middle = vec2(faceAt.x, 0.35);
  vec3 col = camera(uv) * (1.0 - 0.5 * squat * (1.0 - person(uv)));  // the further down, the darker the room
  col += vec3(0.3, 0.8, 1.0) * squat * halo(uv) * (1.0 - person(uv)) * 1.5;   // and the brighter the light around them
  float ring = away(uv, middle) - blast * 1.2;                       // a ring that gets bigger from the moment they stand up
  return col + vec3(0.5, 0.9, 1.0) * glow(abs(ring), 0.02) * exp(-blast * 3.0);
}
```

**One thing, then another.** `blast` asks for standing up, but only if they were down less than 5 seconds ago. Without `low < 5` it would go off at the start, because everybody is standing then.

**Where it goes wrong:** Beginning the game with a squat. **What you see:** `squat` stays near 0. It learns how tall they stand first, so let them stand for a second or two.
**Test it:** `check --show blast`.
**Goes well with:** lava, flamingo, magic. **The one in the picture:** `everything/charge/`.

### flamingo: Stand on one leg
It sees which knee is up, and how far. Left is the left of the screen. “played > 3” gives them three seconds to get a leg up.
They might say: “How long can I stand on one leg, like a flamingo?”

**Names in it**
- `legLeft` `legRight`: How far up that foot is, next to the other one. Left is the left of the screen. 0 on the floor to 1 with the knee as high as the hip. At rest: 0.
- `footLeft` `footRight`: Where each one is on the screen. 0 to 1 across, 0 to 1 up.
- `played`: Seconds since the round began. 0 and up.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `seconds(uv, n, at, tall, color)`: a time, like 12.4.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```json
"ends": "legLeft < 0.3 and legRight < 0.3 and played > 3",
"rank": "longest"
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 foot = legLeft > legRight ? footLeft : footRight;             // the one that's up
  col += vec3(1.0, 0.4, 0.7) * glow(away(uv, foot), 0.05) * max(legLeft, legRight);   // a light on it
  vec4 t = seconds(uv, played, vec2(0.5, 0.92), over < 999.0 ? 0.3 : 0.18, vec3(1.0));   // how long so far, and big at the end
  return mix(col, t.rgb, t.a);
}
```

**Where it goes wrong:** Leaving out `played > 3`. **What you see:** It's over at once, because at the start both feet are on the floor.
**Test it:** `check`. They stand on one leg, then they stop, and that has to end it.
**Goes well with:** lava, longest. **The one in the picture:** `everything/flamingo/`.

## Two faces on one phone

### hats: Two faces, one phone
Two people in the same picture, and it sees both faces. This is two of you sharing one phone. For a friend on their own phone, it’s “players”: 2.
They might say: “Give me a crown and my friend a top hat. Hearts if we both smile”

**Names in it**
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `faceSeen`: 1 while it sees a face, 0 when nobody’s there. 0 or 1. At rest: 1 with somebody there.
- `topAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `faceSeen2`: 1 while it sees two people. The first is always the one on the left of the screen, and the second the one on the right. 0 or 1. At rest: 1 with two people there.
- `tilt2`: How far their head leans. The same as without the 2. At rest: 0.
- `faceWide2`: How near they are, and how wide their face is. The same as without the 2. At rest: 0.
- `topAt2`: Where each one is, for the second face. 0 to 1 across, 0 to 1 up.

**The smallest one that works**
```json
"pictures": { "crown": "👑", "top": "🎩" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec4 a = stamp_crown(uv, topAt + vec2(0.0, 0.05), faceWide, tilt) * faceSeen;       // the one on the left
  vec4 b = stamp_top(uv, topAt2 + vec2(0.0, 0.07), faceWide2, tilt2) * faceSeen2;     // a 2 at the end: the one on the right
  col = mix(col, a.rgb, a.a);
  return mix(col, b.rgb, b.a);
}
```

**The names with a 2.** Every number and place of the face has one: `smile2`, `mouthAt2`, `turn2`. The first is always whoever is on the left of the screen. If they change places, the hats change heads. Hands, arms and legs have no second person.

**Don't put `"players": 2` with it.** That's for two phones, and `check` refuses the two together.

**Where it goes wrong:** Leaving out `* faceSeen2`. **What you see:** When the friend leaves, their hat hangs in the air where they were.
**Test it:** `check`. Each of the three has a second person beside them. The right hat has to be on the right head.
**Goes well with:** share, glare, stickers. **The one in the picture:** `everything/hats/`.

### glare: Stare each other down
It sees when two faces turn to each other. Eyes are hard to read when two faces are small, so this uses the whole head.
They might say: “Lightning between me and my friend when we stare each other down”

**Names in it**
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right. At rest: about 0.
- `noseAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `turn2`: Where the second one’s eyes look, and how far their head turns and nods. The same as without the 2. At rest: 0.
- `noseAt2`: Where each one is, for the second face. 0 to 1 across, 0 to 1 up.
- `clashOn`: 0 to 1 while it’s true.
- `"sounds"`: when, and which one.
- `glow(d, size)`: a soft light around a shape.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"moments": { "clash": "turn > 0.5 and turn2 < -0.5" },
"sounds": { "clash": "zap" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv) * (1.0 - 0.5 * clashOn);
  vec2 a = wide(noseAt), b = wide(noseAt2);
  float d = segment(wide(uv) + vec2(0.0, 0.02 * sin(uv.x * 90.0 + time * 30.0)), a, b);   // a line from nose to nose, that shakes
  return col + vec3(0.4, 0.7, 1.0) * glow(d, 0.02) * clashOn;
}
```

**Where it goes wrong:** Asking for the same sign from both, like `turn > 0.5 and turn2 > 0.5`. **What you see:** It goes off when both look to the right, not at each other. Under 0 is left, over 0 is right.
**Test it:** `check --show clash`.
**Goes well with:** hats, turn, share. **The one in the picture:** `everything/glare/`.

### share: A game on one phone
Two of you play on the same screen, and each has their own points. Leave “players” out: that’s for two phones. The left one’s points stay theirs even if the other one walks off.
They might say: “My friend sits next to me. We race to eat donuts with our mouths”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `scoreLeft` `scoreRight`: With two faces on one phone: the points of the one on the left, and of the one on the right. 0 and up. At rest: 0.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.

**The smallest one that works**
```json
"round": 20,
"things": { "donut": { "picture": "🍩", "size": 0.16, "every": [0.7, 0.4], "caught": "mouth" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec4 p = donut(uv); col = mix(col, p.rgb, p.a);
  vec4 l = number(uv, scoreLeft, vec2(0.25, 0.9), 0.2, vec3(1.0));   // the one on the left of the screen
  vec4 r = number(uv, scoreRight, vec2(0.75, 0.9), 0.2, vec3(1.0));  // the one on the right
  col = mix(col, l.rgb, l.a);
  return mix(col, r.rgb, r.a);
}
```

**Whose point is it?** A thing belongs to whoever's mouth, head or face caught it. A moment's point goes to the one on the right if its test has a name with a 2 in it, like `mouth2`, and else to the one on the left. `score` is both together, and that's what goes on a leaderboard. There's no `won` here: compare `scoreLeft` and `scoreRight` yourself.

**Where it goes wrong:** Showing only `score`, or not using any name with a 2, nor `scoreRight`. **What you see:** Only one of the two can catch anything. The second face is looked for when a name of its own is used.
**Test it:** `check`. Both numbers have to go up.
**Goes well with:** hats, munch, two. **The one in the picture:** `everything/share/`.

## The phone itself

### globe: Shake and tip your phone
It feels the phone being shaken, and which way it leans. Only a phone feels this. On a laptop the arrow keys tip it and S shakes it. A finger that slides works everywhere.
They might say: “Put me in a snow globe. When I shake my phone the snow flies”

**Names in it**
- `phoneTilt`: Which way the phone tips, like a steering wheel. -1 left to 1 right. At rest: 0.
- `phoneLean`: Tipping the top of the phone away, or towards you. -1 towards you to 1 away. At rest: 0.
- `phoneShake`: How hard the phone is being shaken. 0 still to 1 a hard shake, then it fades. At rest: 0.
- `shook`: seconds since it last began, 1000 if it never has.
- `"sounds"`: when, and which one.

**The smallest one that works**
```json
"pictures": { "ball": "🏀" },
"moments": { "shook": "phoneShake > 0.5" },
"sounds": { "shook": "boom" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 at = vec2(0.5 + 0.4 * phoneTilt, 0.25 + 0.2 * phoneLean);     // it rolls to the side the phone is tipped to
  at.y += 0.12 * abs(sin(shook * 9.0)) * exp(-shook * 2.0);          // a shake makes it bounce, less and less
  vec4 p = stamp_ball(uv, at, 0.24, -phoneTilt * 3.0);
  return mix(camera(uv), p.rgb, p.a);
}
```

**Without a phone.** On a laptop the arrow keys tip it and S shakes it, and a finger that slides does both. Valid does that by itself. An iPhone asks if it's okay when they press start.

**Where it goes wrong:** Asking for a face or a hand while they shake it. **What you see:** The picture blurs, and it loses them. Shake first, then smile.
**Test it:** `check --show shook`. Then press the arrow keys and S in the studio, and tip a real phone before you call it done.
**Goes well with:** tilt, noises. **The one in the picture:** `everything/globe/`.

## Sound

### hears: How it hears
It hears five things: how loud, how high, a clap, the bass and the beat. It hears how a voice sounds, not the words. Nothing is recorded, and the sound never leaves the page. The microphone is only asked for when a game uses sound.
They might say: “Five monsters that sing along. Each one hears something else”

**Names in it**
- `loud`: How loud it is, next to the loudest it has heard lately. 0 to 1. At rest: near 0.
- `pitch`: How high the voice is. It stays where it was when they stop. 0 low to 1 high. At rest: 0.
- `pitchHeard`: 1 while it hears a clear note. 0 or 1. At rest: 0.
- `clap`: Jumps to 1 at a clap, then fades fast. 0 to 1. At rest: 0.
- `bass`: How much deep sound there is, like a drum. 0 to 1. At rest: near 0.
- `beat`: Jumps to 1 when the bass hits, then fades fast. As a moment, write only "beat". 0 to 1. At rest: 0.

**The smallest one that works**
```glsl
float bar(vec2 uv, float n, float x) {                                 // one tower: x is where, n is how high
  return step(abs(uv.x - x), 0.07) * step(uv.y, 0.1 + 0.6 * n) * step(0.1, uv.y);
}
vec3 effect(vec2 uv) {
  vec3 col = camera(uv) * 0.6;
  col = mix(col, vec3(1.0, 0.4, 0.4), bar(uv, loud, 0.1));             // how loud
  col = mix(col, vec3(1.0, 0.8, 0.3), bar(uv, pitch * pitchHeard, 0.3)); // how high, only while there's a note
  col = mix(col, vec3(0.4, 1.0, 0.5), bar(uv, clap, 0.5));             // a clap
  col = mix(col, vec3(0.4, 0.7, 1.0), bar(uv, bass, 0.7));             // deep sounds
  return mix(col, vec3(0.8, 0.5, 1.0), bar(uv, beat, 0.9));            // the beat of a song
}
```

**Where it goes wrong:** Asking it to understand a word, like “say banana”. **What you see:** Any word sets it off. It hears how a voice sounds, not what it says. Use loud, high, low or a clap.
**Test it:** `check` makes sounds by itself. Then open it in the browser and make some.
**Goes well with:** shout, sing, clap. **The one in the picture:** `everything/hears/`.

### shout: Shout
The louder you are, the bigger it gets. It gets used to a loud room. Say something quiet, then shout.
They might say: “The louder I shout, the bigger the word AAAH! gets”

**Names in it**
- `mouthAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `loud`: How loud it is, next to the loudest it has heard lately. 0 to 1. At rest: near 0.

**The smallest one that works**
```json
"pictures": { "aah": "AAAH!" }
```
```glsl
vec3 effect(vec2 uv) {
  float wide_ = 0.2 + 0.8 * loud;                                  // the louder, the bigger
  vec2 shake = 0.01 * loud * vec2(sin(time * 50.0), cos(time * 43.0));
  vec4 p = stamp_aah(uv, mouthAt - vec2(0.0, 0.15) + shake, wide_, 0.0);
  return mix(camera(uv), p.rgb, p.a * smoothstep(0.1, 0.3, loud)); // gone when it's quiet
}
```

**Where it goes wrong:** Using `loud` in a game with its own sounds. **What you see:** It sets itself off: the microphone hears the game. Leave the sounds out, or use something other than `loud`.
**Test it:** `check` shouts by itself. The word has to be big in the third picture and gone in the last.
**Goes well with:** sing, clap, both. **The one in the picture:** `everything/shout/`.

### sing: Sing high and low
It hears how high your voice is. Hum, or sing “aaah”. Talking makes it jump about.
They might say: “When I sing high, stretch my neck like a giraffe”

**Names in it**
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `chinAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `pitch`: How high the voice is. It stays where it was when they stop. 0 low to 1 high. At rest: 0.
- `room(uv)`: the room without the person.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  float chin = chinAt.y - 0.03, long_ = pitch * 0.25;           // the higher they sing, the longer the neck
  vec2 q = uv;
  if (uv.y > chin) q.y = max(uv.y - long_, chin);               // the head moves up. Under it the neck is pulled out like gum
  float thin = uv.y > chin && q.y == chin ? step(abs(uv.x - chinAt.x), 0.3 * faceWide) : 1.0;   // only as wide as a neck
  return mix(room(uv), camera(q), person(q) * thin);            // the room behind it stays where it is
}
```

**Where it goes wrong:** Expecting `pitch` to go back to 0 when they stop. **What you see:** The neck stays long. `pitch` stays where it was. Multiply by `pitchHeard`, and it goes back when it's quiet.
**Test it:** `check` sings by itself. The neck has to be longer in the fourth picture than in the last.
**Goes well with:** shout, hears, mouthful. **The one in the picture:** `everything/sing/`.

### clap: Clap
It hears a clap. Any short, loud sound counts, like a knock on the table.
They might say: “When I clap, turn the lights off or on”

**Names in it**
- `clap`: Jumps to 1 at a clap, then fades fast. 0 to 1. At rest: 0.
- `clappedCount`: how many times so far.

**The smallest one that works**
```json
"moments": { "clapped": "clap > 0.8" }
```
```glsl
vec3 effect(vec2 uv) {
  float dark = mod(clappedCount, 2.0);                 // 0, 1, 0, 1: every clap turns it over
  return camera(uv) * mix(1.0, 0.15, dark);
}
```

**Where it goes wrong:** Making the picture flash with every clap. **What you see:** Somebody who claps fast gets more than three flashes a second, and `check` says so. Switch over instead, or fade.
**Test it:** `check --show clapped`. The light has to stay off after the clap.
**Goes well with:** shout, loud, nod. **The one in the picture:** `everything/clap/`.

### loud: Dance to music
It can feel the bass and the beat of a song. Play the song out loud, not in headphones. It hears your game’s own sounds too.
They might say: “Make a neon ring around me that jumps with the music”

**Names in it**
- `faceAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `bass`: How much deep sound there is, like a drum. 0 to 1. At rest: near 0.
- `beat`: Jumps to 1 when the bass hits, then fades fast. As a moment, write only "beat". 0 to 1. At rest: 0.
- `thump`: seconds since it last began, 1000 if it never has.
- `"beat"`: a moment for a thump of bass. Don't write a number after it.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```json
"moments": { "thump": "beat" },
"colors": { "neon": "#FF3DF2" }
```
```glsl
vec3 effect(vec2 uv) {
  float r = 0.32 + 0.1 * bass + 0.05 * exp(-thump * 6.0);               // it swells with the bass and jumps on the beat
  float d = abs(away(uv, faceAt) - r);                                 // how far from the ring
  return camera(uv) * 0.5 + neon * glow(d - 0.005, 0.03) * 1.5;
}
```

**Where it goes wrong:** Trying it with headphones on, or with the sound off. **What you see:** Nothing moves. It hears with the microphone, so the song has to play out loud in the room.
**Test it:** `check --show thump`. Then play a song next to it.
**Goes well with:** clap, again, glow. **The one in the picture:** `everything/loud/`.

### noises: Make a noise
Ten sounds are ready to use, and you can add your own. Your own sound can be an mp3 or wav, up to ten seconds.
They might say: “When I open my mouth, the speakers go BOOM”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `roar`: seconds since it last began, 1000 if it never has.
- `"sounds"`: when, and which one.

**The smallest one that works**
```json
"moments": { "roar": "mouth > 0.45" },
"sounds": { "roar": "boom" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 q = uv - 0.5;
  float kick = 0.06 * exp(-roar * 8.0);          // the picture jumps toward you with the sound
  return camera(0.5 + q * (1.0 - kick));
}
```

**Where it goes wrong:** A sound for something that happens all the time, like `"every 0.2"`. **What you see:** It's a rattle, and nobody plays it twice. Three to six sounds in a whole game is plenty.
**Test it:** `check`, and read “Sounds that played”: every sound you wrote has to be in it. Then listen in the browser.
**Goes well with:** open, clap, teach. **The one in the picture:** `everything/noises/`.

## Tapping

### tap: Tap anywhere
Tap, and something happens right there.
They might say: “When I tap, crack the picture like glass”

**Names in it**
- `tapAt`: Where the last tap was. The tap itself is a moment: "tap". 0 to 1 across, 0 to 1 up.
- `poke`: seconds since it last began, 1000 if it never has.
- `"tap"`: a moment for a finger or a click.

**The smallest one that works**
```json
"moments": { "poke": "tap" },
"colors": { "ring": "#7DF9FF" }
```
```glsl
vec3 effect(vec2 uv) {
  float far = away(uv, tapAt);                                               // tapAt is where the last tap was
  float d = abs(far - poke * 0.8);                                           // a ring that grows from there
  return camera(uv) + ring * smoothstep(0.04, 0.0, d) * smoothstep(0.8, 0.0, poke);
}
```

**Where it goes wrong:** Expecting it to feel a swipe or a finger that's held. **What you see:** Nothing happens. A camera one only hears taps. For dragging and swiping, make a tap game.
**Test it:** `check --show poke`.
**Goes well with:** photo, pick, pop. **The one in the picture:** `everything/tap/`.

### photo: Take a photo
Tap to keep a picture of right now. The photo is only in the game. It isn’t saved anywhere.
They might say: “When I tap, take my photo and drop it on the screen”

**Names in it**
- `snap`: seconds since it last began, 1000 if it never has.
- `snapCount`: how many times so far.
- `"tap"`: a moment for a finger or a click.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"steps"`: a picture that remembers itself. It has its own file.
- `was(uv)`: in a step: what it held a moment ago.
- `step_name(uv)`: what a step holds.

**The smallest one that works**
```json
"moments": { "snap": "tap" },
"steps": { "kept": { "file": "kept.glsl", "size": 1 } }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 q = (uv - vec2(0.72, 0.25)) / 0.4 + 0.5;                         // a small picture in the corner
  float inside = step(abs(q.x - 0.5), 0.5) * step(abs(q.y - 0.5), 0.5);
  return mix(col, step_kept(q).rgb, inside * step(0.5, snapCount));     // only once there is a photo
}
```
```glsl kept.glsl
vec4 effect(vec2 uv) {
  return snap < 0.001 ? vec4(camera(uv), 1.0) : was(uv);   // the picture of the tap itself, and after that the same one
}
```

**Where it goes wrong:** Leaving out `"size": 1`. **What you see:** The photo is soft, because a step is half as big if you don't say. (Drawings and smoke are fine that way.)
**Test it:** `check --show snap`. The small picture has to stay still while the big one moves.
**Goes well with:** tap, stamps, ghosts. **The one in the picture:** `everything/photo/`.

### pick: Pick one for me
Tap, and it spins through a list and stops on one. Everybody has the same chance of getting each one.
They might say: “Tap to spin. Which animal am I today?”

**Names in it**
- `go`: seconds since it last began, 1000 if it never has.
- `goCount`: how many times so far.
- `goLuck`: a new random number, 0 to 1, each time it begins.
- `"tap"`: a moment for a finger or a click.
- `pick_name(t, luck)`: a spin through a list, that stops on one after 2 seconds.

**The smallest one that works**
```json
"moments": { "go": "tap" },
"pictures": { "animal": ["🐸 Frog", "🦊 Fox", "🦉 Owl", "🐙 Octopus"], "ask": "TAP!" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 at = fromFace(vec2(0.0, 1.0));                                           // above the head
  if (goCount < 0.5) { vec4 a = stamp_ask(uv, at, 0.4, 0.0); return mix(col, a.rgb, a.a); }  // before the first tap
  float which = pick_animal(go, goLuck);                                        // spins, and stops after 2 seconds
  vec4 p = stamp_animal(uv, at, 0.45 + 0.1 * exp(-max(go - 2.0, 0.0) * 6.0) * step(2.0, go), 0.0, which);
  return mix(col, p.rgb, p.a);
}
```

**Where it goes wrong:** Picking with `hash(time)`. **What you see:** It never stops, or it stops on the same one every time. `goLuck` is a new one for each tap and stays.
**Test it:** `check --show go`. The last picture is less than two seconds in, so open it in the browser to see it stop.
**Goes well with:** tap, again, stamps. **The one in the picture:** `everything/pick/`.

## Tap games

### tap-tap: Tap something
Tap it and something happens. Tapping next to it can count too. Make it big enough for a thumb.
They might say: “Monsters try to steal my pizza. I tap to slap their hands away”

**The smallest one that works**
```json game.json
"round": 20,
"moves": { "tap": "The hamster" }
```
```js game.js
const holes = [[90, 250], [270, 250], [90, 450], [270, 450]];   // where the four holes are
let up = 0;                                                     // which one the hamster is in

function tap(x, y) {
  if (!hits({ x, y, r: 10 }, { x: holes[up][0], y: holes[up][1], r: 55 })) { me.score = Math.max(0, me.score - 1); sound('wrong'); return; }   // next to it costs one
  me.score += 1;
  sound('pop');
  up = (up + 1 + Math.floor(random(3))) % 4;                    // to another hole, never the same one
}
function draw() {
  sky('#8FD694');
  for (const [x, y] of holes) circle(x, y, 55, '#5C3B28');
  picture('🐹', holes[up][0], holes[up][1], 80);
}
function pretend(hand, skill) { if (hand.luck() < 0.02 + skill * 0.03) hand.tap(...holes[up]); }
```

**Where it goes wrong:** A target as small as its picture. **What you see:** Taps land just next to it, and people say it doesn't work. Let it count from 45 or more around the middle.
**Test it:** `check`. Then play it with your thumb, not with the mouse.
**Goes well with:** tap-juice, tap-sounds, tap-pancakes. **The one in the picture:** `everything/tap-tap/`.

### tap-hold: Hold and let go
It counts how long your finger stays down, until you let go.
They might say: “I blow a gum bubble and let go before it pops on my face”

**Names in it**
- `release(x, y)`: you write it. It's called when the finger is lifted.
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.
- `shake(power)`: shakes the picture. 6 is a bump, 16 is the most.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "hold": "Blow it up, then let go" }
```
```js game.js
let size = 20, bursts = random(90, 150);                        // how big it is, and when it pops

function update() {
  if (finger.down) size += 50 / 60;                             // 50 bigger every second they hold
  if (size > bursts) { sound('boom'); shake(8); next(); }       // too long: nothing for this one
}
function release() {                                            // the finger is lifted
  if (size < 40) return;                                        // only a short tap
  me.score += Math.round(size / 10);
  sound('ding');
  next();
}
function next() { size = 20; bursts = random(90, 150); }
function draw() {
  sky('#FFD9EC', '#B8E4FF');
  circle(180, 330, size, '#FF5C8A', { line: '#C2185B' });
}
function pretend(hand, skill) { if (size < 60 + skill * 30) hand.hold(180, 500); else hand.letGo(); }
```

**Where it goes wrong:** Doing everything in `release` and nothing in `update`. **What you see:** Nothing changes while they hold, so they don't know it's working. Let something grow the whole time.
**Test it:** `check --show 5`.
**Goes well with:** tap-shapes, tap-juice, tap-world. **The one in the picture:** `everything/tap-hold/`.

### tap-drag: Drag it around
Something on the screen follows your finger.
They might say: “I’m a shark in a pool. I drag it around and pop the floats”

**Names in it**
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "drag": "The basket" }
```
```js game.js
let x = 180;                                                    // where the basket is
const fruit = { x: 100, y: -20 };

function update() {
  if (finger.down) x += clamp((finger.x - x) * 0.3, -14, 14);   // toward the finger, quickly but not at once
  fruit.y += 4;
  if (hits({ x: fruit.x, y: fruit.y, r: 18 }, { x, y: 560, w: 100, h: 30 })) { me.score += 1; sound('pop'); next(); }
  if (fruit.y > 660) next();
}
function next() { fruit.x = random(40, 320); fruit.y = -20; }
function draw() {
  sky('#BFE9FF', '#EFFFD8');
  picture('🍎', fruit.x, fruit.y, 44);
  picture('🧺', x, 560, 96);
}
function pretend(hand) { hand.hold(fruit.x, 560); }
```

**Where it goes wrong:** Putting the basket under the finger. **What you see:** Nobody sees it, because their thumb is on top. Keep it at one height, and only follow `finger.x`.
**Test it:** `check --show 6`.
**Goes well with:** tap-pancakes, tap-pictures, tap-tilt. **The one in the picture:** `everything/tap-drag/`.

### tap-swipe: Swipe
Swipe left, right, up or down.
They might say: “I swipe vegetables left and fruit right, fast”

**Names in it**
- `swipe(way, x, y)`: you write it. `way` is 'left', 'right', 'up' or 'down'. It's called after the finger has moved a little.
- `pick(list)`: one of the list, the same on both phones.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "swipe left": "Vegetables", "swipe right": "Fruit" }
```
```js game.js
const kinds = { '🥕': 'left', '🥦': 'left', '🍎': 'right', '🍌': 'right' };   // where each one belongs
let now = pick(Object.keys(kinds)), x = 180, out = 0;

function swipe(way) {                                           // 'left', 'right', 'up' or 'down'
  if (out || way === 'up' || way === 'down') return;
  const right = way === kinds[now];
  if (right) me.score += 1;
  sound(right ? 'right' : 'wrong');
  out = way === 'left' ? -14 : 14;                              // it flies off that way
}
function update() {
  x += out;
  if (x < -60 || x > 420) { now = pick(Object.keys(kinds)); x = 180; out = 0; }
}
function draw() {
  sky('#FFF1C9');
  picture(now, x, 330, 150);
}
function pretend(hand, skill) { if (!out && hand.luck() < 0.03 + skill * 0.03) hand.swipe(kinds[now], 180, 330); }
```

**Where it goes wrong:** Writing a `tap` as well, for something else. **What you see:** Every swipe does the tap first: a swipe begins when the finger lands, and that's a tap. Put one of the two on `button()`, or on a swipe up.
**Test it:** `check`. Then swipe very fast ten times: all ten have to count.
**Goes well with:** tap-course, tap-juice, tap-send. **The one in the picture:** `everything/tap-swipe/`.

### tap-people: A person who moves
A drawn person who can run, jump, slide, ride, cheer, trip or look sad.
They might say: “A leader strikes a pose and I tap the same one”

**Names in it**
- `jump`: How high you’ve jumped. 0 on the floor to 1 for a big jump. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `person(x, floor, tall, { pose, way, shirt })`: `x` and `floor` are where the feet are. The poses are stand, run, jump, slide, trip, ride, cheer and sad.
- `pick(list)`: one of the list, the same on both phones.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "tap": "The same pose" }
```
```js game.js
const poses = ['jump', 'slide', 'cheer', 'sad'];
let leader = pick(poses);

function choose(pose) {
  me.score = Math.max(0, me.score + (pose === leader ? 1 : -1));   // a wrong one costs one, so guessing doesn't help
  sound(pose === leader ? 'right' : 'wrong');
  leader = pick(poses.filter(p => p !== leader));               // another one than before
}
function draw() {
  sky('#7C5CFF', '#4326A8');
  person(180, 330, 190, { pose: leader, shirt: '#FFC93C' });    // x, where the feet are, how tall
  poses.forEach((pose, i) => {
    const x = 60 + i * 80;
    box(x, 500, 72, 120, '#FFFFFF', { round: 14 });
    person(x, 545, 80, { pose });
    zone(x, 500, 72, 120, () => choose(pose), { words: pose }); // a tap in this box
  });
}
function pretend(hand, skill) { if (hand.luck() < 0.01 + skill * 0.03) hand.tap(60 + poses.indexOf(leader) * 80, 500); }
```

**Where it goes wrong:** Giving `person` the middle of the body. **What you see:** They float, or stand in the ground. For a person, `x` and `floor` are the feet.
**Test it:** `check`, and look if you can tell the poses apart in the small pictures.
**Goes well with:** tap-jump, tap-selfie, tap-arms. **The one in the picture:** `everything/tap-people/`.

### tap-jump: Run, jump and land
Somebody who falls, lands on things and bumps into walls.
They might say: “The floor is lava! I run up the furniture and tap to jump”

**Names in it**
- `jump`: How high you’ve jumped. 0 on the floor to 1 for a big jump. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `body(x, y, w, h)`: something that falls and lands. `.jump(640)`, `.vx`, `.move({…})`, and then `.standing`, `.landed`, `.bumped`, `.top`, `.bottom`.
- `person(x, floor, tall, { pose, way, shirt })`: `x` and `floor` are where the feet are. The poses are stand, run, jump, slide, trip, ride, cheer and sad.
- `lose()`: this player is out.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "tap": "Jump" }
```
```js game.js
const FLOOR = 540, hero = body(80, 400, 34, 60);                // across, down, how wide, how tall. All of it, not half
const log = { x: 400, y: FLOOR - 20, w: 40, h: 40 };

function tap() { if (hero.standing) sound('jump'); hero.jump(820); }   // it only jumps if it's standing on something

function update() {
  hero.move({ floor: FLOOR });                                  // every frame. Without this it hangs in the air
  if (hero.landed) sound('land');
  log.x -= 4;
  if (log.x < -30) { log.x = random(400, 560); me.score += 1; }
  if (hero.hits(log)) lose();
}
function draw() {
  sky('#9BE7FF', '#FFF1C9');
  box(180, 590, 360, 100, '#6CC070');
  box(log.x, log.y, log.w, log.h, '#8B5A2B', { round: 8 });
  person(hero.x, hero.bottom, 70, { pose: hero.standing ? 'run' : 'jump' });   // bottom is where the feet are
}
function pretend(hand) { if (hero.standing && log.x > 90 && log.x < 170) hand.tap(180, 400); }
```

**How it falls.** `move()` takes one step of falling, and moves it by `vx`. It has to run in `update()`, every time. Gravity is 1900 unless you say something else: `hero.move({ gravity: 1200, floor: FLOOR })` falls more slowly and jumps higher.

**How high.** `jump(640)` goes 103 up and takes 0.7 seconds. `jump(820)` goes 170 in 0.85 seconds, and `jump(900)` 206 in 0.95. For any other: the power times itself, divided by 3800, and a few pixels less. A ledge that's 150 higher needs 780 or more. A jump only starts when it's standing. A tap a moment too early, or just after it ran off an edge, still counts. In the air it does nothing. For a second jump there, set `hero.vy = -640` yourself, once.

**What it can stand on.** `on` is a list of things to land on from above: it jumps up through them, like a cloud or a shelf. `walls` stop it from every side, and it can stand on top of them too: `.bumped` is the one it ran into. Each is `{ x, y, w, h }`, with `x, y` in the middle: `hero.move({ floor: FLOOR, on: [shelf], walls: [crate] })`. It moves sideways by itself when you set `hero.vx = 120`, that's 120 a second.

**Where it goes wrong:** Calling `move()` in `tap()`, or not at all. **What you see:** They hang in the air and a jump does nothing.
**Test it:** `check`. Does it jump over things that are higher than it can go? Try a log that's 200 tall: it has to be impossible.
**Goes well with:** tap-people, tap-course, tap-race. **The one in the picture:** `everything/tap-jump/`.

### tap-course: Things in your way
Things come at you, far enough apart to get past each one. You both get the same things in your way.
They might say: “Race shopping carts to the checkout. Swipe to dodge the cans”

**Names in it**
- `swipe(way, x, y)`: you write it. `way` is 'left', 'right', 'up' or 'down'. It's called after the finger has moved a little.
- `me.progress`: how far along you are, 0 to 1. It moves the bar at the top.
- `course({ from, to, gap, kinds })`: a list of things to meet, each with `.kind`, `.x` and `.n`.
- `shake(power)`: shakes the picture. 6 is a bump, 16 is the most.
- `pick(list)`: one of the list, the same on both phones.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.
- `finish()`: this player is done, or got there.

**The smallest one that works**
```json game.json
"moves": { "swipe": "Change lanes" },
"rank": "fastest",
"round": 60
```
```js game.js
const road = course({ from: 700, to: 6000, gap: [260, 380], kinds: ['🚗', '🚌', '🚜'] });   // both phones get the same one
for (const c of road) c.lane = pick([0, 1, 2]);
const lanes = [80, 180, 280];
let lane = 1, x = 180, gone = 0, slow = 0;                      // gone: how far we've driven

function swipe(way) { lane = clamp(lane + (way === 'right' ? 1 : way === 'left' ? -1 : 0), 0, 2); }
function update() {
  slow = glide(slow, 0, 1);                                     // back to 0 at 1 a second
  gone += slow > 0 ? 2 : 6;
  x = glide(x, lanes[lane], 900);
  for (const c of road) if (!c.hit && c.lane === lane && Math.abs(c.x - gone) < 50) { c.hit = true; slow = 1; sound('bump'); shake(8); }
  me.progress = gone / 6300;                                    // the bar at the top
  if (gone > 6300) finish();                                    // there!
}
function draw() {
  sky('#4A4560');
  for (let i = 0; i < 16; i++) box(i % 2 ? 130 : 230, (i * 45 + gone) % 720 - 40, 6, 40, '#FFFFFF', { round: 3 });
  for (const c of road) { const y = 500 - (c.x - gone); if (y > -60 && y < 700) picture(c.kind, lanes[c.lane], y, 70); }
  picture('🏎️', x, 500, 76);
}
function pretend(hand, skill) {
  const next = road.find(c => c.x > gone && c.x < gone + 260);
  if (next && next.lane === lane && Math.abs(x - lanes[lane]) < 5 && hand.luck() < skill * 0.1) hand.swipe(lane === 2 ? 'left' : 'right');
}
```

**Where it goes wrong:** Putting things on the road with `random()` for each place. **What you see:** Two come next to each other and there's no way past. `course` keeps the least gap between any two.
**Test it:** `check`. The pretend player has to get to the end in time.
**Goes well with:** tap-race, tap-swipe, tap-world. **The one in the picture:** `everything/tap-course/`.

### tap-world: A world to fly through
A place bigger than the screen, and it moves along with you.
They might say: “I’m a UFO over a farm at night. I hold to beam up the cows”

**Names in it**
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.
- `course({ from, to, gap, kinds })`: a list of things to meet, each with `.kind`, `.x` and `.n`.
- `follow(x, y, zoom)`: puts that place of the world in the middle of the screen.
- `world(() => { … }, part)`: draws things where they are in the world. A `part` under 1 is further away.
- `repeat(every, (x, n) => { … })`: once for each place in view, for fences, trees and clouds.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "hold": "Fly up" }
```
```js game.js
const plane = { x: 0, y: 300, up: 0 };                          // where it is in the world, not on the screen
const stars = course({ from: 420, to: 9000, gap: [150, 260], kinds: ['⭐'] });
for (const s of stars) s.y = 300 + Math.sin(s.x / 380) * 150;

function update() {
  plane.up = clamp(plane.up + (finger.down ? -0.5 : 0.4), -6, 6);
  plane.x += 5;
  plane.y = clamp(plane.y + plane.up, 90, 560);
  for (const s of stars) if (!s.got && hits({ x: plane.x, y: plane.y, r: 26 }, { x: s.x, y: s.y, r: 24 })) { s.got = true; me.score += 1; sound('coin'); }
}
function draw() {
  sky('#4FC3FF', '#FFF3C9');
  follow(plane.x + 90, 320);                                    // this place is in the middle of the screen now
  world(() => repeat(230, (x, n) => circle(x, 660, 130 + noise(n) * 60, '#8FD694')), 0.4);   // hills far away move less
  world(() => {                                                 // what's drawn in here is where it is in the world
    for (const s of stars) if (!s.got && seen({ x: s.x, y: s.y, r: 30 })) picture('⭐', s.x, s.y, 46);
    picture('✈️', plane.x, plane.y, 64);
  });
}
function pretend(hand) { const next = stars.find(s => s.x > plane.x + 10); if (next && plane.y + plane.up * 9 > next.y) hand.hold(180, 400); else hand.letGo(); }
```

**Where it goes wrong:** Drawing the player outside `world()`. **What you see:** It stands still in a corner, or flies out of the picture after a second. Everything that has a place in the world goes inside.
**Test it:** `check --show 10`.
**Goes well with:** tap-course, tap-hold, tap-loud. **The one in the picture:** `everything/tap-world/`.

### tap-pancakes: Time and points
You pick how long a round is and what counts. The clock and the score show up by themselves.
They might say: “Stack pancakes for 45 seconds. A perfect one is 2 points”

**Names in it**
- `shake(power)`: shakes the picture. 6 is a bump, 16 is the most.
- `pop(words, x, y)`: words that fly up and fade.

**The smallest one that works**
```json game.json
"round": 45,
"moves": { "tap": "Drop it" }
```
```js game.js
let x = 60, way = 4, last = 180, high = 0;                      // the one that swings, and where the last one landed

function tap() {
  const off = Math.abs(x - last);                               // how far from the middle of the one below
  if (off > 45) { me.score = Math.max(0, me.score - 1); sound('splat'); shake(6); return; }   // missed the pile
  me.score += off < 10 ? 2 : 1;                                 // a perfect one is 2
  pop(off < 10 ? '+2 Perfect!' : '+1', x, 300);
  sound('pop', Math.min(high, 12));                             // a little higher each time
  last = x;
  high += 1;
}
function update() { x += way; if (x < 60 || x > 300) way = -way; }
function draw() {
  sky('#FFE9C7', '#FFC98B');
  const many = Math.min(high, 6);                               // only the last six are drawn
  for (let i = 0; i < many; i++) box(last, 560 - i * 26, 130, 24, i % 2 ? '#D98E3F' : '#E9A65A', { round: 12 });
  box(x, 200, 130, 24, '#E9A65A', { round: 12 });
}
function pretend(hand, skill) { if (Math.abs(x - last) < 30 - skill * 22) hand.tap(180, 400); }
```

**Where it goes wrong:** Drawing your own clock and score. **What you see:** They're there twice. `me.score` and `"round"` are enough, and Valid shows both at the top. Start your own picture below 58.
**Test it:** `check --show 20`.
**Goes well with:** tap-drag, tap-juice, tap-tap. **The one in the picture:** `everything/tap-pancakes/`.

### tap-pictures: Emoji and your drawings
Any emoji, or a picture you made. It can turn, flip, squash and fade.
They might say: “A cat thinks of a food and I tap the right plate”

**Names in it**
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right. At rest: about 0.
- `button(words, x, y, w, h, press)`: call it in `draw()`. `press` is what it does.
- `pick(list)`: one of the list, the same on both phones.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.
- `wave(seconds, from, to)`: swings between two numbers for ever.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "tap": "What the cat wants" }
```
```js game.js
const food = ['🐟', '🧀', '🍗', '🥛'];
let wants = pick(food), glad = 0;                               // glad: seconds the cat is still happy

function give(f) {
  if (f === wants) { me.score += 1; glad = 0.5; sound('pop'); } else { me.score = Math.max(0, me.score - 1); sound('wrong'); }
  wants = pick(food.filter(k => k !== wants));
}
function update() { glad = glide(glad, 0, 1); }
function draw() {
  sky('#C9B6FF', '#8C6BFF');
  picture('🐱', 180, 320, 170, { turn: glad ? wave(0.3, -0.2, 0.2) : 0, squash: 1 + glad * 0.2 });   // it wiggles when it's glad
  card(270, 180, 90, 80);
  picture(wants, 270, 180, 54);
  food.forEach((f, i) => button(f, 60 + i * 80, 540, 72, 72, () => give(f), { size: 40 }));
}
function pretend(hand, skill) { if (hand.luck() < 0.01 + skill * 0.03) hand.tap(wants); }
```

**Where it goes wrong:** `picture('cat.png', …)` for a drawing of your own. **What you see:** `check` says there's no such picture. Say the folder too: `picture('pictures/cat.png', …)`.
**Test it:** `check`.
**Goes well with:** tap-tap, tap-shapes, tap-drag. **The one in the picture:** `everything/tap-pictures/`.

### tap-shapes: Draw it with shapes
Boxes, circles, lines and bars. A whole robot is made of them.
They might say: “A robot charges up. I tap when its battery is full”

**Names in it**
- `bar(x, y, w, h, part, color)`: a bar that's filled from 0 to 1. `x, y` is its middle, like a box.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "tap": "When it's full" }
```
```js game.js
let full = 0;                                                   // how full the battery is, 0 to 1

function update() { full += 0.4 / 60; if (full > 1.15) { full = 0; sound('wrong'); } }
function tap() {
  const good = full > 0.85 && full <= 1.05;
  if (good) me.score += 1;
  sound(good ? 'zap' : 'wrong');
  full = 0;
}
function draw() {
  sky('#26324F', '#4B6CB7');
  box(180, 230, 150, 120, '#C7D3E8', { round: 24 });            // the head
  circle(145, 225, 16, full > 0.85 ? '#5EE08A' : '#26324F');    // eyes: green when it's time
  circle(215, 225, 16, full > 0.85 ? '#5EE08A' : '#26324F');
  line(180, 170, 180, 130, '#C7D3E8', 8);                       // and what's on top of it
  circle(180, 126, 10, '#FF5C6C');
  box(180, 400, 190, 190, '#9FB3D1', { round: 24 });            // the body
  bar(180, 400, 140, 34, full, '#5EE08A');                      // filled from 0 to 1
}
function pretend(hand, skill) { if (full > 0.87 + (1 - skill) * 0.2) hand.tap(180, 400); }
```

**Where it goes wrong:** Drawing the background last. **What you see:** Everything is gone. `draw()` paints from back to front, so `sky` is always the first line.
**Test it:** `check`.
**Goes well with:** tap-pictures, tap-people, tap-hold. **The one in the picture:** `everything/tap-shapes/`.

### tap-juice: Make it feel good
A hit shakes the screen, throws sparks and makes a noise.
They might say: “When I whack the piñata, make it shake and throw candy”

**Names in it**
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right. At rest: about 0.
- `shake(power)`: shakes the picture. 6 is a bump, 16 is the most.
- `burst(x, y, color, many)`: sparks. Once you've used `follow()`, `burst` and `pop` take a place in the world, not on the screen.
- `pop(words, x, y)`: words that fly up and fade.
- `pick(list)`: one of the list, the same on both phones.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.

**The smallest one that works**
```json game.json
"round": 20,
"moves": { "tap": "The piñata" }
```
```js game.js
let kick = 0;                                                   // 1 right after a hit, then back to 0

function tap(x, y) {
  if (kick > 0.4 || !hits({ x, y, r: 10 }, { x: 180, y: 300, r: 80 })) return;   // it has to swing back first
  me.score += 1;
  kick = 1;
  shake(7);                                                     // the whole picture
  burst(x, y, pick(['#FF5C8A', '#FFC93C', '#5EE08A']), 14);     // sparks where the finger was
  pop('+1', x, y - 40);                                         // words that fly up
  sound('splat', me.score % 5);                                 // not the same sound every time
}
function update() { kick = glide(kick, 0, 4); }
function draw() {
  sky('#FFB347', '#FF7E5F');
  line(180, 58, 180, 230, '#7A4B2A', 5);
  picture('🪅', 180, 300, 150 + kick * 30, { turn: Math.sin(time * 40) * 0.2 * kick });
}
function pretend(hand, skill) { if (hand.luck() < 0.03 + skill * 0.05) hand.tap(180, 300); }
```

**Where it goes wrong:** Everything at full power all the time. **What you see:** Nothing feels special, and people get dizzy. Small for a normal hit, big only for the best one.
**Test it:** `check --show 5`. Then play it with the sound off, and with it on.
**Goes well with:** tap-sounds, tap-tap, tap-pancakes. **The one in the picture:** `everything/tap-juice/`.

### tap-sounds: Play a tune
Play a sound higher or lower, and do the next thing a moment later.
They might say: “It plays a tune on four colors and I tap it back”

**Names in it**
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right. At rest: about 0.
- `after(seconds, () => { … })`: does it later.
- `pick(list)`: one of the list, the same on both phones.
- `lose()`: this player is out.

**The smallest one that works**
```json game.json
"round": 60,
"moves": { "tap": "The same tune" }
```
```js game.js
const colors = ['#FF5C6C', '#FFC93C', '#5EE08A', '#4FA8E8'], notes = [0, 4, 7, 12];   // how much higher each one is
let tune = [pick([0, 1, 2, 3])], at = 0, lit = -1, listening = true;                  // at: how many they've tapped back

play();
function play() {
  listening = true;
  at = 0;
  tune.forEach((n, i) => after(0.6 + i * 0.45, () => light(n)));                      // one after the other
  after(0.6 + tune.length * 0.45, () => { listening = false; });                      // and now it's their turn
}
function light(n) { lit = n; sound('ding', notes[n]); after(0.25, () => { lit = -1; }); }
function press(n) {
  if (listening) return;
  light(n);
  if (n !== tune[at]) { sound('wrong'); lose(); return; }
  at += 1;
  if (at === tune.length) { me.score += 1; tune.push(pick([0, 1, 2, 3])); play(); }   // one longer
}
function draw() {
  sky('#1E1B3A');
  text(listening ? 'Listen…' : 'Your turn!', 180, 130, { size: 32 });
  colors.forEach((c, i) => { const x = i % 2 ? 265 : 95, y = i < 2 ? 280 : 450; box(x, y, 150, 150, c, { round: 26, alpha: lit === i ? 1 : 0.45 }); zone(x, y, 150, 150, () => press(i), { words: `color ${i + 1}` }); });
}
function pretend(hand, skill) { if (!listening && hand.luck() < 0.05) hand.tap(`color ${(hand.luck() < 0.93 + skill * 0.06 ? tune[at] : 0) + 1}`); }
```

**Where it goes wrong:** Writing `sound('ding', 440)`. **What you see:** It's so high that nobody hears it. The number is in steps of a piano: 1 is the next key, 12 the same note one octave up, -12 one down.
**Test it:** `check`, then listen in the browser.
**Goes well with:** tap-clap, tap-juice, tap-tap. **The one in the picture:** `everything/tap-sounds/`.

### tap-race: A race from a list
Say what’s in the way and what you do there. The running is done for you. No code at all, only game.json.
They might say: “Make a race with pots to jump and hedges to slide under”

**Names in it**
- `jump`: How high you’ve jumped. 0 on the floor to 1 for a big jump. At rest: 0.

**The smallest one that works**
```json game.json
"how": "Jump and slide!",
"track": {
  "kinds": {
    "pot": { "do": "jump", "picture": "🪴" },
    "hedge": { "do": "slide" },
    "board": { "do": "fast", "picture": "🛹" }
  },
  "course": 16
}
```

No `game.js` at all. Valid runs it, draws it, jumps on a tap and slides on a swipe down. `"do"` is one of five things: `jump` over it, `slide` under it, `climb` on top of it, `fast` makes you quicker, and `throw` is something to throw at your friend. `"course"` can also be a list, in the order you want them: `["pot", "pot", "hedge"]`.

To draw it yourself, add a `game.js` with `function draw() { track.draw({ sky: ['#101430', '#3A2E6E'], ground: '#2B2440' }); }`. You can also give it `back`, `thing`, `front`, `me` and `rival`, each a function that draws that part.

**Where it goes wrong:** Adding `"rank": "points"` to it. **What you see:** `check` says a track is won by the fastest. For points, use `course()` in a `game.js` of your own.
**Test it:** `check`. The bar at the top has to get to the end.
**Goes well with:** tap-course, tap-jump, tap-friend. **The one in the picture:** `everything/tap-race/`.

### tap-questions: A quiz from a list
Write the questions. The first answer is the right one, and they get shuffled. No code at all, only game.json.
They might say: “Make a quiz about animals for me and a friend”

**The smallest one that works**
```json game.json
"how": "Fast and right gets the most",
"players": 2,
"questions": {
  "seconds": 8,
  "list": [
    { "ask": "Which one sleeps hanging upside down?", "answers": ["Bat", "Fox", "Goat", "Frog"], "picture": "🌙" },
    { "ask": "How many legs does an ant have?", "answers": ["6", "4", "8", "10"], "picture": "🐜" },
    { "ask": "Which one can fly backward?", "answers": ["Hummingbird", "Eagle", "Owl", "Duck"], "picture": "🐦" }
  ]
}
```

No `game.js` at all. The first answer is always the right one: Valid mixes them before anybody sees them. A fast right answer gets more than a slow one, and the first tap counts. Write more questions than `"rounds"` asks for, and it's another quiz every time.

**Where it goes wrong:** Putting the right answer in a different place each time. **What you see:** The quiz says a right answer is wrong. The first one in the list is right, always.
**Test it:** `check`, and read every question out loud. Is there only one right answer?
**Goes well with:** tap-quizlook, tap-friend, tap-fingers. **The one in the picture:** `everything/tap-questions/`.

### tap-quizlook: Make the quiz yours
The same quiz, with your colors and your own place behind it.
They might say: “Make my quiz about space, with a rocket that moves”

**Names in it**
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right. At rest: about 0.
- `wave(seconds, from, to)`: swings between two numbers for ever.
- `quiz.draw({…})`: draws the quiz with your own colors.

**The smallest one that works**
```json game.json
"how": "Tap the right answer",
"questions": {
  "seconds": 9,
  "list": [
    { "ask": "Which planet has the big rings?", "answers": ["Saturn", "Mars", "Venus"], "picture": "🪐" },
    { "ask": "What do we call a rock that falls from space?", "answers": ["Meteorite", "Comet", "Moon"], "picture": "☄️" }
  ]
}
```
```js game.js
function draw() {
  quiz.draw({
    sky: ['#0B1030', '#3B1E6B'],                                                          // top and bottom
    colors: ['#FF6B6B', '#4D9DFF', '#FFC145', '#9B6BFF'],                                 // one for each answer
    back() {                                                                              // your own place, behind the cards
      for (let i = 0; i < 30; i++) circle(noise(i) * 360, noise(i + 50) * 640, 1 + noise(i + 90) * 2, '#FFFFFF');
      picture('🚀', 180 + wave(4, -120, 120), 62, 40, { turn: 0.8 });                     // best above the card, from y 50 to 75
    },
  });
}
```

**Where it goes wrong:** Drawing the questions and the buttons yourself. **What you see:** The taps don't count, or the answers are always in the same order. Leave that to `quiz.draw`, and only change how it looks.
**Test it:** `check`, and look if the words are easy to read on your background.
**Goes well with:** tap-questions, tap-shapes, tap-pictures. **The one in the picture:** `everything/tap-quizlook/`.

### tap-friend: One line for a friend
The same game on two phones. Valid shows both scores and who won. You both get the same bubbles, so it’s fair.
They might say: “Now let me play it against a friend”

**The smallest one that works**
```json game.json
"players": 2,
"round": 20,
"moves": { "tap": "The bubbles" }
```
```js game.js
let bubbles = [];

function update() {
  if (bubbles.length < 5 && Math.floor(time * 60) % 20 === 0) bubbles.push({ x: random(50, 310), y: 680, r: 34 });   // random: the same on both phones
  for (const b of bubbles) b.y -= 2.4;
  bubbles = bubbles.filter(b => b.y > 30);
}
function tap(x, y) {
  const b = bubbles.find(o => hits({ x, y, r: 10 }, o));
  if (!b) return;
  bubbles.splice(bubbles.indexOf(b), 1);
  me.score += 1;
  sound('pop');
}
function draw() {
  sky('#4FC3FF', '#1C6DD0');
  for (const b of bubbles) circle(b.x, b.y, b.r, '#FFFFFF', { alpha: 0.35, line: '#FFFFFF' });
}
function pretend(hand, skill) { const b = bubbles.find(o => o.y < 560 && o.y > 100); if (b && hand.luck() < 0.03 + skill * 0.04) hand.tap(b.x, b.y - 8); }
```

**Where it goes wrong:** Asking `random()` for more because of something a player did, like `tap() { … x = random(50, 310) }`. **What you see:** After the first tap the two phones have different bubbles, and it isn't fair any more. Take a new one by the clock, or make the list at the start.
**Test it:** `check`. It plays against a pretend friend. The end has to say who won.
**Goes well with:** tap-together, tap-send, tap-race. **The one in the picture:** `everything/tap-friend/`.

### tap-together: Both of you on one screen
You see where your friend is, live. Numbers you put on me show up on your friend’s phone as rival.
They might say: “We’re on a stage. First one in the spotlight gets points”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.
- `rival`: the friend: `.here`, `.score`, and every number you put on `me`.
- `person(x, floor, tall, { pose, way, shirt })`: `x` and `floor` are where the feet are. The poses are stand, run, jump, slide, trip, ride, cheer and sad.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.

**The smallest one that works**
```json game.json
"players": 2,
"round": 30,
"moves": { "drag": "Into the light" }
```
```js game.js
let light = 180, goal = 180;                                    // where the light is, and where it's going
me.x = 90;                                                      // what's on `me` goes to the friend by itself

function update() {
  if (Math.floor(time * 60) % 150 === 0) goal = random(60, 300);
  light = glide(light, goal, 90);
  if (finger.down) me.x = glide(me.x, finger.x, 260);
  const mine = Math.abs(me.x - light) < 45, theirs = rival.here && Math.abs(rival.x - light) < 45;
  if (mine && !theirs && Math.floor(time * 60) % 20 === 0) me.score += 1;   // only if you're in it alone
}
function draw() {
  sky('#1B1338', '#3A2470');
  shape([[light - 20, 58], [light + 20, 58], [light + 60, 560], [light - 60, 560]], '#FFF3B0', { alpha: 0.3 });
  box(180, 600, 360, 80, '#6B3FA0');
  if (rival.here) person(rival.x ?? 90, 560, 110, { who: 'rival' });        // rival.x is me.x on the other phone. Empty before the first news
  person(me.x, 560, 110, { pose: finger.down ? 'run' : 'stand' });
}
function pretend(hand) { hand.hold(light, 500); }
```

**Where it goes wrong:** Putting a list or a sentence on `me`. **What you see:** It never gets there, and `check` says so. Only numbers, yes or no, and words that are written in `game.js` go across.
**Test it:** `check --show 10`. Both people have to be in the picture.
**Goes well with:** tap-friend, tap-send, tap-drag. **The one in the picture:** `everything/tap-together/`.

### tap-send: Throw one at your friend
What you do shows up on your friend’s phone.
They might say: “Pillow fight with a friend. I throw, or I hide behind mine”

**Names in it**
- `swipe(way, x, y)`: you write it. `way` is 'left', 'right', 'up' or 'down'. It's called after the finger has moved a little.
- `receive(what, n)`: you write it. It's called when something from the friend arrives.
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.
- `rival`: the friend: `.here`, `.score`, and every number you put on `me`.
- `send(what, n)`: a word and a number for the friend.
- `face(who, x, y, r)`: a small round face: 'me' or 'rival'.
- `shake(power)`: shakes the picture. 6 is a bump, 16 is the most.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.

**The smallest one that works**
```json game.json
"players": 2,
"round": 25,
"moves": { "swipe up": "Throw", "hold": "Hide" }
```
```js game.js
let ready = 0, coming = 0;                                      // seconds until my next throw, and until theirs is here
me.hits = 0;

function swipe(way) {
  if (way !== 'up' || ready > 0 || me.hide) return;
  ready = 1;
  sound('whoosh');
  send('snowball');                                             // a word, and a number if you like: send('snowball', 3)
  if (!rival.here) me.score += 1;                               // alone there's nobody to hide, so every throw counts
}
function receive(what) { if (what === 'snowball') coming = 0.6; }   // runs on the friend's phone when it gets there
function update() {
  me.hide = finger.held > 0.2 && finger.held < 1.2;             // no longer than a second, or nobody ever comes out
  ready = glide(ready, 0, 1);
  const was = coming;
  coming = glide(coming, 0, 1);
  if (was > 0 && coming === 0 && !me.hide) {                    // it's here, and only this phone knows if I'm hiding
    me.hits += 1;
    sound('splat');
    shake(9);
  }
  if (rival.here) me.score = rival.hits ?? 0;                   // my points: how often I hit them. Their phone counts that
}
function draw() {
  sky('#7FB8F0', '#EAF6FF');
  if (rival.here) face('rival', 180, 200, 50);
  if (rival.hide) box(180, 230, 150, 90, '#FFFFFF', { round: 20 });
  if (ready > 0.4) circle(180, mix(200, 560, (ready - 0.4) / 0.6), 20, '#FFFFFF');
  if (coming > 0) circle(180, mix(480, 200, coming / 0.6), mix(120, 20, coming / 0.6), '#FFFFFF', { line: '#A9C8E8' });
  if (me.hide) box(180, 570, 320, 180, '#FFFFFF', { round: 30, line: '#A9C8E8' });
}
function pretend(hand, skill) {
  if (finger.held > 0.4 && coming === 0) hand.letGo();
  else if (!finger.down && hand.luck() < (coming > 0 ? skill * 0.03 : 0.005)) hand.hold(180, 560);   // hides from about half of them
  else if (!finger.down && ready === 0 && coming === 0 && hand.luck() < 0.08) hand.swipe('up', 180, 560);
}
```

**Not from `update()`.** Something sent 60 times a second is mostly dropped, because ten a second is the most. For something that changes all the time, like a place, put it on `me`.

**Where it goes wrong:** Giving yourself the point when you throw. **What you see:** It scores even when your friend was hiding. Let their phone decide, count it on `me`, and read it on yours as `rival`.
**Test it:** `check`. In the row with a friend, both get points, and somebody hides at some point.
**Goes well with:** tap-together, tap-friend, tap-hold. **The one in the picture:** `everything/tap-send/`.

## Tap games that see you

### tap-faces: Make the face it asks for
It can tell eight faces apart. Every name for your face works in a tap game, the same as with the camera.
They might say: “It shows a face and I have to make it, fast”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `smile`: How big your smile is. 0 to 1. At rest: 0.
- `blink`: How shut your eyes are, both together. 0 to 1. At rest: 0.
- `eyes`: that part of the face. 0 to 1.
- `pick(list)`: one of the list, the same on both phones.
- `camera()`: fills the screen with the player.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "mouth": "Open wide", "smile": "Smile", "blink": "Shut your eyes" }
```
```js game.js
const faces = { '😮': () => mouth > 0.45, '😁': () => smile > 0.6, '😌': () => blink > 0.6 };   // each with what has to be true
let now = pick(Object.keys(faces)), since = 0;                  // since: when this one came up

function update() {
  if (time - since < 0.6 || !faces[now]()) return;              // not yet, or not the right face
  me.score += 1;
  sound('right');
  now = pick(Object.keys(faces).filter(f => f !== now));
  since = time;
}
function draw() {
  camera();                                                     // the player, over the whole screen
  card(180, 150, 150, 150);
  picture(now, 180, 150, 110);
}
function pretend(hand, skill) {
  const doing = time - since > 1.2 - skill * 0.5;
  hand.show('mouth', doing && now === '😮' ? 1 : 0);
  hand.show('smile', doing && now === '😁' ? 1 : 0);
  hand.show('blink', doing && now === '😌' ? 1 : 0);
}
```

**Where it goes wrong:** Giving the point the moment the picture changes. **What you see:** They still have the last face on, and get a point for nothing. Leave half a second first.
**Test it:** `check`. Then try each face yourself in the browser.
**Goes well with:** tap-mouth, tap-wink, tap-thumbs. **The one in the picture:** `everything/tap-faces/`.

### tap-mouth: Your face works here too
Every name for your face works in a tap game: mouth, smile, tilt.
They might say: “My real mouth eats the snacks. I shut it for hot peppers”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "mouth": "Eat it" }
```
```js game.js
let y = -30, hot = false, x = 180;                              // the snack that's falling

function update() {
  y += 4;
  if (y > 660) next();
  const open = mouth > 0.45 || finger.down;                     // a real mouth, or a finger for who has no camera
  if (open && Math.abs(y - 480) < 30) {
    me.score = Math.max(0, me.score + (hot ? -2 : 1));
    sound(hot ? 'splat' : 'pop');
    next();
  }
}
function next() { y = -30; x = random(150, 210); hot = random() < 0.3; }
function draw() {
  sky('#FFD59E', '#FF9A6B');
  circle(180, 480, 70, '#FFE08A');
  circle(180, 490, 12 + 34 * Math.max(mouth, finger.down ? 1 : 0), '#5C1A1A');   // it opens as wide as the real one
  picture(hot ? '🌶️' : '🍩', x, y, 50);
}
function pretend(hand, skill) { hand.show('mouth', !hot && y > 440 && y < 520 && skill > 0.1 ? 1 : 0); }
```

**Where it goes wrong:** Only the face, and nothing for a finger. **What you see:** Somebody without a camera, or in a dark room, can't play at all. Let a tap do the same.
**Test it:** `check`. Then play it once with your mouth and once with a finger.
**Goes well with:** tap-faces, tap-selfie, tap-loud. **The one in the picture:** `everything/tap-mouth/`.

### tap-hat: Stack hats on your head
It finds your eyes, nose, mouth, chin and forehead. From your forehead to your mouth says how big your face is, so a hat still fits when you lean back.
They might say: “Hats fall and I stack them on my head”

**Names in it**
- `turn`: Looking to the left of the screen, or to the right. -1 left to 1 right. At rest: about 0.
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `mouthAt` `topAt`: Where each one is on the screen. topAt is the top of your forehead. `.x` and `.y`, on the screen.
- `camera()`: fills the screen with the player.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "head": "Get under it" }
```
```js game.js
let x = 100, y = -20, pile = 0;                                 // the hat that's falling, and how many are on

function update() {
  y += 3.5;
  const tall = Math.hypot(topAt.x - mouthAt.x, topAt.y - mouthAt.y);           // forehead to mouth: how big the face is on the screen
  const top = topAt.y - tall * 0.3 - Math.min(pile, 6) * tall * 0.3;           // the top of the pile
  if (y > top - 12 && y < top + 24 && Math.abs(x - topAt.x) < tall * 0.8) { pile += 1; me.score += 1; sound('land'); next(); }
  if (y > 660) next();
}
function next() { x = random(60, 300); y = -20; }
function draw() {
  camera();
  const tall = Math.hypot(topAt.x - mouthAt.x, topAt.y - mouthAt.y), many = Math.min(pile, 6);
  for (let i = 0; i < many; i++) picture('🎩', topAt.x, topAt.y - tall * (0.5 + i * 0.3), tall * 1.5, { turn: -tilt });
  picture('🎩', x, y, tall * 1.5);
}
function pretend(hand) { hand.show('head', [x, 380]); }
```

**Where it goes wrong:** A hat of a fixed size, like 90. **What you see:** It's huge on somebody who sits far back. Measure the face and make it as big as that.
**Test it:** `check --show 8`.
**Goes well with:** tap-selfie, tap-tilt, tap-hands. **The one in the picture:** `everything/tap-hat/`.

### tap-hands: Your hands work here too
Every name for your hands and arms works in a tap game.
They might say: “I close my real hand to grab the fireflies”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. `.x` and `.y`, on the screen.
- `open1`: How many fingers are up, out of five. 0 is a fist, 0.4 is two, 1 is all of them. 0 to 1, in fifths. At rest: 0.
- `burst(x, y, color, many)`: sparks. Once you've used `follow()`, `burst` and `pop` take a place in the world, not on the screen.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "hand": "Grab the fireflies" }
```
```js game.js
const fly = { x: 120, y: 300, r: 26 };
let shut = false;                                               // was the hand a fist a moment ago?

function update() {
  fly.x = clamp(fly.x + (noise(time * 2) - 0.5) * 6, 40, 320);  // it wanders about
  fly.y = clamp(fly.y + (noise(time * 2 + 99) - 0.5) * 6, 110, 560);
  const fist = hand1Seen > 0.5 && open1 < 0.3;
  if (fist && !shut && Math.hypot(hand1.x - fly.x, hand1.y - fly.y) < 60) {      // only as it closes
    me.score += 1;
    sound('coin');
    burst(fly.x, fly.y, '#FFF176');
    fly.x = random(50, 310);
    fly.y = random(130, 520);
  }
  shut = fist;
}
function draw() {
  sky('#0B1A33', '#1E3A5F');
  circle(fly.x, fly.y, 30, '#FFF176', { alpha: 0.25 });
  circle(fly.x, fly.y, 10, '#FFF176');
  if (hand1Seen > 0.5) picture(open1 < 0.3 ? '✊' : '🖐️', hand1.x, hand1.y, 80);
}
function pretend(hand, skill) { hand.show('hand1', [fly.x, fly.y]); hand.show('open1', Math.floor(time * (1 + skill * 2)) % 2); }
```

**Where it goes wrong:** Letting a fist that stays shut catch things. **What you see:** They keep it shut and wave it around, and get everything. Ask if it was open a moment ago.
**Test it:** `check --show 6`.
**Goes well with:** tap-pinch, tap-fingers, tap-hat. **The one in the picture:** `everything/tap-hands/`.

### tap-wink: Wink to splash
It sees which eye you shut. Check that the other eye is open. If you don’t, a blink counts too.
They might say: “Ducks at the fair. I wink on their side to splash them”

**Names in it**
- `blinkLeft` `blinkRight`: How shut each eye is, by itself, for a wink. Left is the left of the screen. 0 to 1. At rest: 0.
- `pick(list)`: one of the list, the same on both phones.
- `wave(seconds, from, to)`: swings between two numbers for ever.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "wink": "The duck's side" }
```
```js game.js
let side = pick(['left', 'right']), y = 320, since = 0;

function update() {
  const left = blinkLeft > 0.6 && blinkRight < 0.4, right = blinkRight > 0.6 && blinkLeft < 0.4;   // one shut, the other open
  if (time - since < 0.5 || !(left || right)) return;
  const good = left === (side === 'left');
  me.score = Math.max(0, me.score + (good ? 1 : -1));
  sound(good ? 'splat' : 'wrong');
  side = pick(['left', 'right']);
  since = time;
}
function draw() {
  sky('#8FE3FF', '#3BA7D9');
  picture('🦆', side === 'left' ? 90 : 270, y + wave(1.5, -8, 8), 110, { flip: side === 'left' });
}
function pretend(hand, skill) {
  const doing = time - since > 1.1 - skill * 0.5;
  hand.show('blinkLeft', doing && side === 'left' ? 1 : 0);
  hand.show('blinkRight', doing && side === 'right' ? 1 : 0);
}
```

**Where it goes wrong:** Only asking about one eye: `blinkLeft > 0.6`. **What you see:** Every blink counts, on both sides. Say that the other eye is open.
**Test it:** `check`. Some people can't wink: ask three.
**Goes well with:** tap-faces, tap-torch, tap-mouth. **The one in the picture:** `everything/tap-wink/`.

### tap-torch: Aim with your eyes
It sees your eyes look left or right. Glasses can make it jump about. lookUp is the same for up and down.
They might say: “My eyes aim a flashlight, and it finds ghosts”

**Names in it**
- `look`: Where your eyes look, with your head still. -1 left to 1 right. At rest: 0.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "look": "Point the light" }
```
```js game.js
let ghost = 270, seen_ = 0, x = 180;                            // where the ghost is, how long the light is on it, and the light

function update() {
  x = glide(x, 180 + look * 140, 500);                          // look goes from -1, left, to 1, right
  seen_ = Math.abs(x - ghost) < 60 ? seen_ + 1 / 60 : 0;
  if (seen_ > 0.6) { me.score += 1; sound('zap'); ghost = ghost > 180 ? random(50, 120) : random(240, 310); seen_ = 0; }
}
function draw() {
  sky('#0A0A18', '#191932');
  shape([[180, 640], [x - 70, 200], [x + 70, 200]], '#FFF6C2', { alpha: 0.25 });
  picture('👻', ghost, 260, 90, { alpha: Math.abs(x - ghost) < 60 ? 1 : 0.12 });
}
function pretend(hand, skill) { hand.show('look', clamp((ghost - 180) / 140, -1, 1) * (skill > 0.05 ? 1 : 0)); }
```

**Where it goes wrong:** Moving the light straight to `look`, without `glide`. **What you see:** It shakes, because eyes are never quite still.
**Test it:** `check`. Then try it with your head still and only your eyes moving.
**Goes well with:** tap-wink, tap-near, tap-tilt. **The one in the picture:** `everything/tap-torch/`.

### tap-near: Lean in and out
It sees how near your face is.
They might say: “Lean in and I’m a giant kicking houses. Lean back and I’m tiny”

**Names in it**
- `near`: How near your face is. 0 far to 1 right up close. At rest: about 0.4.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "near": "Fit the ring" }
```
```js game.js
let size = 60, ring = 90, far = 1;                              // the bubble, the ring's size, and how far away the ring still is

function update() {
  size = glide(size, 30 + near * 110, 260);                     // near is 0, far away, to 1, right up close
  far -= 0.5 / 60;
  if (far > 0) return;
  const fits = size < ring && size > ring - 45;                 // through it, but not too small
  if (fits) me.score += 1;
  sound(fits ? 'ding' : 'bump');
  far = 1;
  ring = random(65, 135);
}
function draw() {
  sky('#20124D', '#5B2A86');
  circle(180, 320, ring, null, { line: '#FFC93C', lineWidth: 6 + 10 * (1 - far) });   // no color inside, only the edge
  circle(180, 320, size, '#8FE3FF', { alpha: 0.5, line: '#FFFFFF' });
}
function pretend(hand, skill) { hand.show('near', clamp((ring - 22 - 30) / 110 + (1 - skill) * 0.15)); }
```

**Where it goes wrong:** Asking for a `near` of 0.95 or 0.05. **What you see:** They have to press their nose to the screen, or leave the chair. Stay between 0.2 and 0.8.
**Test it:** `check`. Then play it on a phone in your hand and on a laptop.
**Goes well with:** tap-torch, tap-tilt, tap-hat. **The one in the picture:** `everything/tap-near/`.

### tap-tilt: Steer with your head
It sees how far your head leans. A finger works too. tilt is over 0 when you lean left, so put a minus in front of it.
They might say: “I tilt my head to roll a ball past the holes”

**Names in it**
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.
- `course({ from, to, gap, kinds })`: a list of things to meet, each with `.kind`, `.x` and `.n`.
- `lose()`: this player is out.

**The smallest one that works**
```json game.json
"round": 40,
"moves": { "tilt": "Roll the ball" }
```
```js game.js
const ball = { x: 180, y: 520, r: 18 };
const holes = course({ from: 300, to: 9000, gap: [170, 260], kinds: ['hole'] });
for (const h of holes) h.at = random(60, 300);
let gone = 0;

function update() {
  gone += 3;
  const push = finger.down ? clamp((finger.x - ball.x) / 60, -1, 1) : clamp(-tilt * 3, -1, 1);   // minus: tilt is over 0 to the left
  ball.x = clamp(ball.x + push * 5, 20, 340);
  me.score = Math.floor(gone / 60);                             // a point for each piece of the way
  for (const h of holes) if (hits(ball, { x: h.at, y: 520 - (h.x - gone), r: 14 })) { sound('lose'); lose(); }
}
function draw() {
  sky('#C98B52', '#8F5A2E');
  for (const h of holes) { const y = 520 - (h.x - gone); if (y > -40 && y < 680) circle(h.at, y, 30, '#2B1608'); }
  circle(ball.x, ball.y, ball.r, '#E8EDF5', { line: '#9AA7BC' });
}
function pretend(hand) {
  const h = holes.find(o => o.x > gone - 40), away_ = h.at > 180 ? h.at - 90 : h.at + 90;        // round the next one
  hand.show('tilt', clamp((ball.x - away_) / 60, -0.4, 0.4));
}
```

**Where it goes wrong:** Leaving out the minus. **What you see:** The ball rolls the wrong way: it goes left when they lean right.
**Test it:** `check --show 10`. Then lean both ways yourself.
**Goes well with:** tap-near, tap-drag, tap-torch. **The one in the picture:** `everything/tap-tilt/`.

### tap-selfie: Your face on your player
Your real face, small and round, anywhere in your game. Only on your own screen. Your friend sees a drawn one: the picture is never sent.
They might say: “My real face eats a cake faster than my friend’s”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `face(who, x, y, r)`: a small round face: 'me' or 'rival'.
- `burst(x, y, color, many)`: sparks. Once you've used `follow()`, `burst` and `pop` take a place in the world, not on the screen.
- `pop(words, x, y)`: words that fly up and fade.

**The smallest one that works**
```json game.json
"round": 20,
"face": true,
"moves": { "mouth": "Take a bite" }
```
```js game.js
let shut = true, cake = 1;                                      // cake: how much is left

function bite() {
  me.score += 1;
  cake -= 0.1;
  sound('pop');
  burst(230, 380, '#FFB6D5');
  if (cake < 0.05) { cake = 1; me.score += 3; pop('+3 All gone!', 180, 250); }
}
function tap() { bite(); }
function update() {
  if (mouth < 0.25) shut = true;
  if (mouth > 0.45 && shut) { shut = false; bite(); }           // once for each time it opens. It has to shut again first
}
function draw() {
  sky('#FFE3F1', '#FFB6D5');
  picture('🎂', 240, 400, 60 + 160 * cake);
  face('me', 110, 360, 75);                                     // their real face, round. Nothing on the friend's phone
}
function pretend(hand, skill) { hand.show('mouth', Math.floor(time * (2 + skill * 2)) % 2); }
```

**Where it goes wrong:** Leaving out `"face": true`. **What you see:** There's a drawn face, not theirs. The line in `game.json` is what puts the camera on it.
**Test it:** `check`. It uses a drawn face, so look at the real one in the browser.
**Goes well with:** tap-mouth, tap-hat, tap-people. **The one in the picture:** `everything/tap-selfie/`.

### tap-fingers: Answer with your fingers
It counts the fingers you hold up, on both hands. Wait a moment before it counts, so a hand still going up isn’t an answer.
They might say: “Ask me math. I hold up the answer on my fingers”

**Names in it**
- `hand1Seen` `hand2Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1` `hand2`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. `.x` and `.y`, on the screen.
- `open1` `open2`: How many fingers are up, out of five. 0 is a fist, 0.4 is two, 1 is all of them. 0 to 1, in fifths. At rest: 0.
- `bar(x, y, w, h, part, color)`: a bar that's filled from 0 to 1. `x, y` is its middle, like a box.

**The smallest one that works**
```json game.json
"round": 40,
"moves": { "fingers": "The answer" }
```
```js game.js
let a = 1, b = 2, held = 0;                                     // the sum, and how long they've held up the right answer

ask();
function ask() { a = Math.floor(random(0, 5)); b = Math.floor(random(1, 6)); held = 0; }
function update() {
  const up = Math.round((open1 * hand1Seen + open2 * hand2Seen) * 5);   // open1 goes in fifths: all five is 1
  held = up === a + b ? held + 1 / 60 : 0;
  if (held > 0.6) { me.score += 1; sound('right'); confetti(); ask(); } // for a moment, so a hand going up doesn't count
}
function draw() {
  sky('#2A9D8F', '#1B6F66');
  text(`${a} + ${b}`, 180, 260, { size: 90 });
  bar(180, 380, 240, 22, held / 0.6, '#FFC93C');
}
function pretend(hand, skill) {
  const n = time % 3 > 1.6 - skill ? a + b : 0;
  hand.show('hand1', [90, 480]); hand.show('open1', Math.min(n, 5) / 5);
  hand.show('hand2', [270, 480]); hand.show('open2', Math.max(n - 5, 0) / 5);
}
```

**Where it goes wrong:** Taking the first number it sees. **What you see:** On the way to five they go past one, two and three, and every one is a wrong answer. Wait half a second.
**Test it:** `check`. Then hold up a seven, with two hands.
**Goes well with:** tap-hands, tap-thumbs, tap-questions. **The one in the picture:** `everything/tap-fingers/`.

### tap-pinch: Pick it up
Pinch to pick something up, move your hand, and let go to drop it.
They might say: “I pinch berries and drop them in a basket”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `hand1`: Where the middle of the palm is. With two up, hand1 is the one on the left of the screen. `.x` and `.y`, on the screen.
- `tip1`: Where the tip of the pointing finger is. `.x` and `.y`, on the screen.
- `pinch1`: How close the thumb is to the pointing finger’s tip. 0 apart to 1 touching. At rest: 0.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "pinch": "Pick it up", "hand": "Drop it in" }
```
```js game.js
const berry = { x: 80, y: 300, r: 24 };
let holding = false;

function update() {
  const shut = hand1Seen > 0.5 && pinch1 > 0.7;
  if (shut && !holding && Math.hypot(tip1.x - berry.x, tip1.y - berry.y) < 50) { holding = true; sound('pop'); }
  if (holding) { berry.x = tip1.x; berry.y = tip1.y; }          // it goes where the fingers go
  if (holding && pinch1 < 0.4) {                                // let go: a lower number than to pick it up
    holding = false;
    if (hits(berry, { x: 280, y: 540, w: 130, h: 110 })) { me.score += 1; sound('coin'); }
    berry.x = random(40, 180);
    berry.y = random(150, 400);
  }
}
function draw() {
  sky('#D7F5C8', '#A9DE91');
  picture('🧺', 280, 540, 130);
  picture('🍓', berry.x, berry.y, 54);
  if (hand1Seen > 0.5) circle(tip1.x, tip1.y, 12, '#FFFFFF', { alpha: 0.7 });
}
function pretend(hand, skill) {
  const t = (time * (0.4 + skill * 0.3)) % 1, to = t < 0.45 ? [berry.x, berry.y] : [280, 530];
  hand.show('hand1', to); hand.show('tip1', to); hand.show('pinch1', t > 0.35 && t < 0.85 ? 1 : 0);
}
```

**Where it goes wrong:** The same number to pick up and to let go: `pinch1 > 0.7` and `pinch1 < 0.7`. **What you see:** It falls out of their hand all the time, because the number wobbles around 0.7. Let go only under 0.4.
**Test it:** `check --show 5`.
**Goes well with:** tap-hands, tap-drag, tap-fingers. **The one in the picture:** `everything/tap-pinch/`.

### tap-thumbs: Thumbs up for yes
It can tell a thumbs up from a flat hand.
They might say: “Ask silly questions. Thumbs up is yes, flat hand is no”

**Names in it**
- `kiss`: How far your lips push out. 0 to 1. At rest: 0.
- `open1`: How many fingers are up, out of five. 0 is a fist, 0.4 is two, 1 is all of them. 0 to 1, in fifths. At rest: 0.
- `thumbsUp1`: A thumbs up: the thumb straight up, the other fingers folded. 0 to 1. At rest: 0.
- `pop(words, x, y)`: words that fly up and fade.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "thumbs up": "Yes", "fingers": "Flat hand: no" }
```
```js game.js
const asks = [['Would you kiss a frog?', '🐸'], ['Pizza for breakfast?', '🍕'], ['Would you ride a shark?', '🦈'], ['Socks in bed?', '🧦']];
let n = 0, held = 0, said = '';

function update() {
  const yes = thumbsUp1 > 0.5, no = open1 > 0.9;           // all five fingers up
  held = yes || no ? held + 1 / 60 : 0;
  if (held < 0.6) return;
  said = yes ? 'YES!' : 'NOPE!';
  me.score += 1;                                                // there's no wrong answer: each one is a point
  sound(yes ? 'ding' : 'boom');
  pop(said, 180, 420, { size: 48 });
  held = -1;                                                    // a second of rest, so one hand isn't two answers
  n = (n + 1) % asks.length;
}
function draw() {
  sky('#FF7E5F', '#C2417C');
  picture(asks[n][1], 180, 180, 110);
  text(asks[n][0], 180, 300, { size: 32, w: 300 });
  text('👍 yes      ✋ no', 180, 560, { size: 28 });
}
function pretend(hand) { const yes = n % 2 === 0, on = held > -0.5; hand.show('thumbsUp1', on && yes ? 1 : 0); hand.show('open1', on && !yes ? 1 : 0); }
```

**Where it goes wrong:** A thumbs down for no. **What you see:** It isn't one of the things it can tell apart. Use a flat hand, or a shake of the head with `turn`.
**Test it:** `check`.
**Goes well with:** tap-fingers, tap-faces, tap-questions. **The one in the picture:** `everything/tap-thumbs/`.

### tap-arms: Strike the pose
It sees how far up each arm is, and draws them where they really are. Sit back a little, so it can see your shoulders.
They might say: “It shows a pose and I do it with my arms”

**Names in it**
- `armLeft` `armRight`: How far up that arm is. Left is the left of the screen. 0 down, 0.5 straight out, 1 straight up. At rest: 0.
- `pick(list)`: one of the list, the same on both phones.

**The smallest one that works**
```json game.json
"round": 40,
"moves": { "arms": "The same pose" }
```
```js game.js
const poses = [[1, 1], [0.5, 0.5], [1, 0.5], [0.5, 1]];         // left arm, right arm: 0.5 is straight out, 1 straight up
let now = pick(poses), held = 0;

function update() {
  const close = Math.abs(armLeft - now[0]) < 0.2 && Math.abs(armRight - now[1]) < 0.2;   // near enough
  held = close ? held + 1 / 60 : 0;
  if (held > 0.5) { me.score += 1; sound('right'); now = pick(poses.filter(p => p !== now)); held = 0; }
}
function stick(x, y, left, right, color) {                      // a small person whose arms are where we say
  const arm = (side, up) => line(x, y, x + side * 60 * Math.sin(up * Math.PI), y + 60 * Math.cos(up * Math.PI), color, 10);
  circle(x, y - 34, 18, color);
  line(x, y, x, y + 80, color, 12);
  arm(-1, left);
  arm(1, right);
}
function draw() {
  sky('#3D2C8D', '#1C0C5B');
  stick(180, 200, now[0], now[1], '#FFC93C');                   // the one to copy
  stick(180, 440, armLeft, armRight, held ? '#5EE08A' : '#FFFFFF');   // you
}
function pretend(hand, skill) { const on = time % 2.5 > 1.2 - skill; hand.show('armLeft', on ? now[0] : 0); hand.show('armRight', on ? now[1] : 0); }
```

**Where it goes wrong:** Asking for exactly 0.5. **What you see:** Nobody ever gets it. Allow 0.2 more or less.
**Test it:** `check`. Then step back until your shoulders are in the picture, and try each pose.
**Goes well with:** tap-people, tap-hands, tap-thumbs. **The one in the picture:** `everything/tap-arms/`.

### tap-legs: Jump, squat, one leg up
It sees your hips, knees and feet, and what your legs do. Put the phone down and stand well back. A phone in your hand can’t see your feet, so a swipe works too.
They might say: “Shout a move, like jump or squat, and I have to do it fast”

**Names in it**
- `jump`: How high you’ve jumped. 0 on the floor to 1 for a big jump. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `person(x, floor, tall, { pose, way, shirt })`: `x` and `floor` are where the feet are. The poses are stand, run, jump, slide, trip, ride, cheer and sad.
- `shake(power)`: shakes the picture. 6 is a bump, 16 is the most.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "jump": "Over the rope" }
```
```js game.js
let next = 2, hit = -9;                                         // when the rope gets to the feet, and when it last hit

function update() {
  if (time < next) return;
  if (jump > 0.35) { me.score += 1; sound('coin'); }            // in the air at that moment
  else { hit = time; sound('bump'); shake(8); }
  next = time + mix(2, 1.2, time / 30);                         // sooner and sooner
}
function draw() {
  sky('#8FD3FF', '#E8F7FF');
  box(180, 610, 360, 90, '#6CC070');
  person(180, 566 - jump * 90, 220, { pose: time - hit < 0.4 ? 'trip' : jump > 0.35 ? 'jump' : 'stand' });
  const y = 566 - clamp((next - time) * 420, 0, 460);           // the rope comes down from the top, and is at the feet at `next`
  line(0, y, 360, y, '#FF5C6C', 8);
}
function pretend(hand, skill) { hand.show('jump', next - time < 0.12 + 0.1 * skill ? 1 : 0); }
```

**Where it goes wrong:** A jump that has to be exactly on time. **What you see:** Nobody gets it. The camera is a little late, about a tenth of a second, so let them be early.
**Test it:** `check`. Then lean the phone on something, stand back until your feet are in the picture, and jump on the spot.
**Goes well with:** tap-arms, tap-people. **The one in the picture:** `everything/tap-legs/`.

### tap-twins: The same face, together
Two people in front of one phone, and it sees what each face does. This is two of you sharing one phone. For a friend on their own phone, it’s “players”: 2.
They might say: “My friend and I have to pull the same face at the same time”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `faceSeen2`: 1 while it sees two people. The first is always the one on the left of the screen, and the second the one on the right. 0 or 1. At rest: 1 with two people there.
- `mouth2`: What the second one’s face does. Each is like the one without the 2. The same as without the 2. At rest: 0.
- `burst(x, y, color, many)`: sparks. Once you've used `follow()`, `burst` and `pop` take a place in the world, not on the screen.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "friend": "Both open wide" }
```
```js game.js
let kept = 0;                                                   // for how many updates both have done it

function update() {
  kept = mouth > 0.45 && mouth2 > 0.45 ? kept + 1 : 0;          // one of them stops, and it starts again
  if (kept === 20) { me.score += 1; sound('right'); burst(180, 200, '#FFC93C', 24); }   // a third of a second. Once, until they shut
}
function draw() {
  sky('#4B7BEC', '#8854D0');
  picture(mouth > 0.45 ? '😮' : '🙂', 100, 340, 130);            // the one on the left
  picture(mouth2 > 0.45 ? '😮' : '🙂', 260, 340, 130);           // the one on the right
  text(faceSeen2 ? 'Together!' : 'Get a friend in the picture', 180, 170, { size: 34, w: 320 });
}
function pretend(hand, skill) {
  const on = time % 2.4;
  hand.show('mouth', on > 1.2 ? 1 : 0);
  hand.show('mouth2', on > 1.5 - skill * 0.2 ? 1 : 0);          // the second one is a little later
}
```

**Where it goes wrong:** Asking for both in the same instant. **What you see:** They're sure they did it, and nothing happens. Count while both hold it, as `kept` does.
**Test it:** `check`. Then get somebody next to you: the pretend ones are never in each other's way.
**Goes well with:** tap-faces, tap-mouth. **The one in the picture:** `everything/tap-twins/`.

### tap-marble: Tip the phone
It feels which way the phone tips, and when it’s shaken. Only a phone feels this. On a laptop the arrow keys tip it and S shakes it. A finger that slides works everywhere, by itself.
They might say: “A marble rolls the way I tip my phone, and hops when I shake it”

**Names in it**
- `phoneTilt`: Which way the phone tips, like a steering wheel. -1 left to 1 right. At rest: 0.
- `phoneLean`: Tipping the top of the phone away, or towards you. -1 towards you to 1 away. At rest: 0.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "tip": "Roll to the star" }
```
```js game.js
const ball = { x: 180, y: 480 };
let star = { x: random(50, 310), y: random(120, 560) };

function update() {
  ball.x = clamp(ball.x + phoneTilt * 6, 24, 336);              // -1 is tipped all the way left, 1 all the way right
  ball.y = clamp(ball.y - phoneLean * 6, 90, 616);              // 1 is the top of the phone away from them, so up the screen
  if (Math.hypot(ball.x - star.x, ball.y - star.y) > 40) return;
  me.score += 1;
  sound('coin');
  star = { x: random(50, 310), y: random(120, 560) };
}
function draw() {
  sky('#7BD88F', '#4DB6AC');
  picture('⭐', star.x, star.y, 56);
  circle(ball.x, ball.y, 22, '#FF5A7A');
}
function pretend(hand, skill) {
  hand.show('phoneTilt', clamp((star.x - ball.x) / 60, -1, 1) * (0.4 + skill * 0.6));
  hand.show('phoneLean', clamp((ball.y - star.y) / 60, -1, 1) * (0.4 + skill * 0.6));
}
```

**Where it goes wrong:** Making them tip it so far that they can't see the screen. **What you see:** They play it with their neck bent. All the way is only 35 degrees, so half should be enough.
**Test it:** `check`. Then the arrow keys in the studio, and a real phone.
**Goes well with:** tap-tilt, tap-drag. **The one in the picture:** `everything/tap-marble/`.

### tap-loud: Your voice works here too
Every name for sounds works in a tap game: loud, clap, sing. Let a finger do it too, for when it has to be quiet.
They might say: “I make noise to keep a cat flying through the gaps”

**Names in it**
- `loud`: How loud it is, next to the loudest it has heard lately. 0 to 1. At rest: near 0.
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.
- `body(x, y, w, h)`: something that falls and lands. `.jump(640)`, `.vx`, `.move({…})`, and then `.standing`, `.landed`, `.bumped`, `.top`, `.bottom`.
- `course({ from, to, gap, kinds })`: a list of things to meet, each with `.kind`, `.x` and `.n`.
- `lose()`: this player is out.

**The smallest one that works**
```json game.json
"round": 40,
"moves": { "loud": "Fly up" }
```
```js game.js
const cat = body(90, 300, 44, 44), walls = course({ from: 420, to: 9000, gap: [240, 300], kinds: ['wall'] });
for (const w of walls) w.gap = random(180, 460);                // where the hole is
let gone = 0;

function update() {
  gone += 2.6;
  if (loud > 0.4 || finger.down) cat.vy = Math.max(cat.vy - 90, -260);   // noise lifts it. A finger does too
  cat.move({ gravity: 900, floor: 600 });
  if (cat.top < 60) { cat.y = 82; cat.vy = 0; }
  for (const w of walls) {
    const x = w.x - gone;
    if (!w.past && x < 60) { w.past = true; me.score += 1; sound('ding'); }
    if (Math.abs(x - cat.x) < 46 && Math.abs(cat.y - w.gap) > 78) { sound('bump'); lose(); return; }
  }
}
function draw() {
  sky('#A0E7FF', '#FDF6D8');
  for (const w of walls) { const x = w.x - gone; if (x > -40 && x < 400) { box(x, (w.gap - 100) / 2, 46, w.gap - 100, '#6CC070'); box(x, (w.gap + 100 + 640) / 2, 46, 540 - w.gap, '#6CC070'); } }
  picture('🐱', cat.x, cat.y, 56);
}
function pretend(hand) { const w = walls.find(o => o.x - gone > 50); hand.show('loud', cat.y + cat.vy * 0.12 > w.gap + 16 ? 1 : 0); }
```

**Where it goes wrong:** Making it only work with noise. **What you see:** In class or at night nobody can play. A finger should do the same.
**Test it:** `check --show 8`.
**Goes well with:** tap-sing, tap-clap, tap-world. **The one in the picture:** `everything/tap-loud/`.

### tap-sing: Sing to steer
It hears how high or low you sing.
They might say: “I sing, and my voice draws hills for a skater to ride”

**Names in it**
- `pitch`: How high the voice is. It stays where it was when they stop. 0 low to 1 high. At rest: 0.
- `pitchHeard`: 1 while it hears a clear note. 0 or 1. At rest: 0.
- `finger`: where it is, `.x` and `.y`; `.down`, yes or no; `.held`, for how many seconds.
- `course({ from, to, gap, kinds })`: a list of things to meet, each with `.kind`, `.x` and `.n`.
- `glide(now, to, speed)`: goes to a number at this speed a second, and stops there.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "sing": "High is up" }
```
```js game.js
let y = 400, gone = 0;
const stars = course({ from: 380, to: 9000, gap: [150, 230], kinds: ['⭐'] });
for (const s of stars) s.y = random(150, 520);

function update() {
  gone += 3;
  if (pitchHeard > 0.5) y = glide(y, 540 - pitch * 420, 420);   // only while there's a note. High is up, and up is less
  else if (finger.down) y = glide(y, finger.y, 420);
  else y = glide(y, 520, 90);                                   // it sinks slowly when it's quiet
  for (const s of stars) if (!s.got && hits({ x: 90, y, r: 26 }, { x: s.x - gone, y: s.y, r: 24 })) { s.got = true; me.score += 1; sound('coin'); }
}
function draw() {
  sky('#FFB88C', '#DE6262');
  for (const s of stars) if (!s.got && s.x - gone < 400 && s.x - gone > -40) picture('⭐', s.x - gone, s.y, 46);
  picture('🐦', 90, y, 60, { flip: true });
}
function pretend(hand, skill) { const s = stars.find(o => !o.got && o.x - gone > 70); hand.show('pitchHeard', 1); hand.show('pitch', clamp((540 - s.y) / 420 + (1 - skill) * 0.1)); }
```

**Where it goes wrong:** Forgetting that down is more in a tap game. **What you see:** Singing high makes it dive. Take it away from the bottom: `540 - pitch * 420`.
**Test it:** `check --show 6`. Then hum low and high.
**Goes well with:** tap-loud, tap-clap, tap-world. **The one in the picture:** `everything/tap-sing/`.

### tap-clap: Clap on the beat
It hears a clap, and the beat of a song. Any short, loud sound counts, like a knock on the table.
They might say: “I clap when the dot hits the ring”

**Names in it**
- `clap`: Jumps to 1 at a clap, then fades fast. 0 to 1. At rest: 0.
- `pop(words, x, y)`: words that fly up and fade.

**The smallest one that works**
```json game.json
"round": 30,
"moves": { "clap": "In the ring" }
```
```js game.js
let x = -20, quiet = true;                                      // the dot that comes along, and: was it quiet before?

function hit() {
  const off = Math.abs(x - 270);                                // how far from the ring
  me.score = Math.max(0, me.score + (off < 12 ? 2 : off < 34 ? 1 : -1));
  pop(off < 12 ? 'Perfect!' : off < 34 ? 'Good' : 'Too soon', 270, 240);
  sound(off < 34 ? 'ding' : 'wrong');
  x = -20;
}
function tap() { hit(); }
function update() {
  x += 4;
  if (x > 390) x = -20;
  if (clap < 0.3) quiet = true;
  if (clap > 0.8 && quiet) { quiet = false; hit(); }            // once for each clap
}
function draw() {
  sky('#241663', '#8C1C84');
  line(0, 320, 360, 320, '#FFFFFF', 3);
  circle(270, 320, 34, null, { line: '#FFC93C', lineWidth: 6 });
  circle(x, 320, 18, '#5EE08A');
}
function pretend(hand, skill) { hand.show('clap', Math.abs(x - 270) < 6 + (1 - skill) * 18 ? 1 : 0); }
```

**Where it goes wrong:** Leaving out `quiet`. **What you see:** One clap counts five times, because it fades over a few frames.
**Test it:** `check`. Then clap along: a clap is heard a moment late, so don't make the ring too small.
**Goes well with:** tap-sounds, tap-loud, tap-sing. **The one in the picture:** `everything/tap-clap/`.

## Things that fly

### falling: Catch it in your mouth
Things fall down, and an open mouth eats them. Up to six kinds of thing can fly at once.
They might say: “Make popcorn fall, and I catch it in my mouth”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `corn(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.

**The smallest one that works**
```json
"things": { "corn": { "picture": "🍿", "size": 0.18, "every": 0.8, "speed": 0.5, "caught": "mouth" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = corn(uv);                        // all the popcorn there is right now. Valid moves it and sees what's eaten
  return mix(camera(uv), p.rgb, p.a);
}
```

**Where it goes wrong:** Leaving out `"caught"`. **What you see:** It falls past an open mouth. Nothing is caught until you say by what.
**Test it:** `check --show corn`. It has to shrink into the mouth.
**Goes well with:** munch, fountain, noises. **The one in the picture:** `everything/falling/`.

### munch: Snack attack
A game. Eat the food and leave the socks. Twenty seconds. "points" under 0 takes some away, but a score never goes under 0.
They might say: “Make a game. I eat the food that falls. Socks take away points”
Made of: fire, falling, timer, ending

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `score`: Points so far. 0 and up. At rest: 0.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `food(uv)`: all of them, drawn.
- `foodGot`: seconds since one was caught, 1000 if never.
- `sock(uv)`: all of them, drawn.
- `sockGot`: seconds since one was caught, 1000 if never.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"points"`: what one is worth. Under 0 takes points away.
- `"round"`: how many seconds it lasts.
- `"sounds"`: when, and which one.

**The smallest one that works**
```json
"round": 20,
"things": {
  "food": { "picture": "food", "size": 0.2, "every": [1.0, 0.45], "speed": [0.4, 0.75], "caught": "mouth" },
  "sock": { "picture": "🧦", "size": 0.2, "every": 2.5, "caught": "mouth", "points": -2 }
},
"pictures": { "food": ["🍔", "🍕", "🍓"] },
"sounds": { "foodGot": "pop", "sockGot": "splat", "tick": "tick", "end": "win" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }

vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  col += vec3(0.1, 0.6, 0.1) * exp(-sockGot * 5.0);                                  // everything goes green after a sock
  col = put(put(col, food(uv)), sock(uv));
  float big = over < 999.0 ? 0.45 : 0.18 + 0.06 * exp(-foodGot * 8.0);               // big at the end, a small bump for each bite
  vec2 at = over < 999.0 ? vec2(0.5, 0.6) : vec2(0.5, 0.92);
  return put(col, number(uv, score, at, big, vec3(1.0)));
}
```

**Where it goes wrong:** Making the good and the bad ones look alike. **What you see:** People eat everything and call it unfair. They have to be able to tell in the first second, by color and shape.
**Test it:** `check`. Each of the three people shows other catches, the bad ones too. The number has to be readable in all of them.
**Goes well with:** falling, streak, two. **The one in the picture:** `everything/munch/`.

### fountain: Grab it
Catch things with your hands. These ones shoot up and fall back down. A list of pictures gives a random one each time.
They might say: “Make fish jump out of the river, and let me grab them”

**Names in it**
- `fish(uv)`: all of them, drawn.
- `fishGot`: seconds since one was caught, 1000 if never.
- `fishGotAt`: where that was.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"from"`: where it starts: top, bottom, left, right, sides, mouth, hand or anywhere.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"gravity"`: 0 falls at one speed. Over 0 falls faster and faster.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```json
"things": { "fish": { "picture": "mix", "size": 0.2, "from": "bottom", "every": 0.5, "speed": 1.3, "gravity": 1.2, "caught": "hand" } },
"pictures": { "mix": ["🐟", "🐠", "🐡", "🦐"] }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = fish(uv);                                                     // from a list of pictures, so each is a random one
  vec3 col = mix(camera(uv), p.rgb, p.a);
  return col + vec3(0.4, 0.8, 1.0) * glow(away(uv, fishGotAt), 0.05) * exp(-fishGot * 6.0);  // a flash of light where one was caught
}
```

**Where it goes wrong:** `"from": "bottom"` without `"gravity"`. **What you see:** They float up and out at the top, and never come back down. 1.2, with a speed of 1.3, throws them up and lets them fall.
**Test it:** `check --show fish`.
**Goes well with:** swat, magic, falling. **The one in the picture:** `everything/fountain/`.

### swat: Hit it
See where you hit it, and when.
They might say: “Throw oranges at me. When I hit one, chop it in half”

**Names in it**
- `orange(uv)`: all of them, drawn.
- `orangeGot`: seconds since one was caught, 1000 if never.
- `orangeGotAt`: where that was.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"from"`: where it starts: top, bottom, left, right, sides, mouth, hand or anywhere.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"spin"`: how much it turns. 0 keeps it straight.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.

**The smallest one that works**
```json
"things": { "orange": { "picture": "🍊", "size": 0.2, "from": "sides", "every": 1.1, "speed": 0.4, "spin": 2, "caught": "hand" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 m = orange(uv);
  vec3 col = mix(camera(uv), m.rgb, m.a);
  for (int i = 0; i < 10; i++) {                                                    // ten drops fly out where it was hit
    float a = float(i) * 0.63, far = 0.5 * orangeGot;                                // orangeGot: seconds since the hit
    vec2 at = unwide(wide(orangeGotAt) + vec2(cos(a), sin(a) - 1.5 * orangeGot) * far);  // orangeGotAt: where it was
    col = mix(col, vec3(1.0, 0.65, 0.2), fill(away(uv, at) - 0.02) * smoothstep(0.7, 0.4, orangeGot));
  }
  return col;
}
```

**Where it goes wrong:** Drawing the drops at `hand1`. **What you see:** They move along with the hand after the hit. `orangeGotAt` stays where it happened.
**Test it:** `check --show orange`.
**Goes well with:** fountain, pop, lasers. **The one in the picture:** `everything/swat/`.

### dodge: Dodge it
Things fly at your face, and you get out of the way.
They might say: “I’m in the gym and dodgeballs fly at my face. I have to duck”

**Names in it**
- `ball(uv)`: all of them, drawn.
- `ballGot`: seconds since one was caught, 1000 if never.
- `ballGotCount`: how many were caught.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"from"`: where it starts: top, bottom, left, right, sides, mouth, hand or anywhere.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"points"`: what one is worth. Under 0 takes points away.
- `"round"`: how many seconds it lasts.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.

**The smallest one that works**
```json
"round": 20,
"ends": "ballGotCount >= 3",
"rank": "longest",
"things": { "ball": { "picture": "🏐", "size": 0.22, "from": "top", "every": [1.4, 0.6], "speed": [0.5, 1.0], "caught": "face", "points": -1 } }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 kick = 0.03 * exp(-ballGot * 8.0) * vec2(sin(time * 60.0), cos(time * 47.0));   // it shakes when one hits
  vec4 b = ball(uv);
  vec3 col = mix(camera(uv + kick), b.rgb, b.a);
  vec4 n = number(uv, 3.0 - ballGotCount, vec2(0.5, 0.92), 0.16, vec3(1.0));           // lives left
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Starting the balls so fast that nobody can move in time. **What you see:** The first round is over in five seconds. The slowest one needs more than a second to cross the screen: speed 0.5 is two seconds.
**Test it:** `check --show ball`, and read how long the best one lasted.
**Goes well with:** longest, straight, falling. **The one in the picture:** `everything/dodge/`.

### eggs: Don’t drop it
Miss one, and something happens where it fell. phoneGoneCount is how many you’ve missed.
They might say: “Phones fall. If I miss one, smash it on the floor”

**Names in it**
- `phone(uv)`: all of them, drawn.
- `phoneGone`: seconds since one got away, 1000 if never.
- `phoneGoneAt`: where that was.
- `phoneGoneCount`: how many got away.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"ends"`: what ends it early.

**The smallest one that works**
```json
"round": 20,
"ends": "phoneGoneCount >= 3",
"things": { "phone": { "picture": "📱", "size": 0.14, "every": [1.6, 0.8], "speed": [0.35, 0.6], "caught": "hand" } },
"pictures": { "crash": "💥" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 e = phone(uv);
  vec3 col = mix(camera(uv), e.rgb, e.a);
  vec4 p = stamp_crash(uv, vec2(phoneGoneAt.x, 0.08), 0.35, 0.0);          // phoneGoneAt: where the last one got away
  col = mix(col, p.rgb, p.a * smoothstep(1.5, 1.0, phoneGone));
  vec4 n = number(uv, 3.0 - phoneGoneCount, vec2(0.85, 0.92), 0.16, vec3(1.0, 0.4, 0.3));  // how many they can still miss
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Thinking a miss takes points away. **What you see:** People let them all fall and lose nothing. A missed one costs no points. Let misses end the round, like here.
**Test it:** `check`. The people in it are good and hardly miss, so play it yourself and let three fall.
**Goes well with:** fountain, streak, longest. **The one in the picture:** `everything/eggs/`.

### pile: Stack it up
What you catch piles up, and the next one has to land on top. Two numbers, like [1.3, 0.7], mean how it starts and how it ends up. That’s how a game gets harder. Show the last five or six: a taller pile runs out of screen.
They might say: “Stack burgers on my head. A pigeon steals two of them”

**Names in it**
- `score`: Points so far. 0 and up. At rest: 0.
- `cake(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"spin"`: how much it turns. 0 keeps it straight.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"pile"`: how much taller the pile gets for each point, in screen widths.
- `onPile(i, many)`: where number `i` of the pile sits. 0 is the lowest.

**The smallest one that works**
```json
"round": 25,
"pile": 0.05,
"things": { "cake": { "picture": "🥞", "size": 0.3, "every": 1.2, "speed": 0.5, "spin": 0, "caught": "head" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 c = cake(uv);
  vec3 col = mix(camera(uv), c.rgb, c.a);
  float first = max(score - 6.0, 0.0);                                    // only the last six are drawn
  for (int i = 0; i < 6; i++) {
    float n = first + float(i);
    if (n >= score) break;                                                // there are only as many as they've caught
    vec4 p = stamp_cake(uv, onPile(n, score), 0.3, 0.0);                  // onPile: where number n of the pile sits
    col = mix(col, p.rgb, p.a);
  }
  return col;
}
```

**Where it goes wrong:** Putting them one above the other yourself, starting at `topAt`. **What you see:** The next one lands on the head, inside the pile. With `"pile"`, Valid knows how high it is, and `onPile` follows it. Use `head`, not `face`: that one only catches what has already fallen in front of the eyes.
**Test it:** `check`, and look at the last picture of the first row: a pile, standing on the head.
**Goes well with:** streak, stickers, munch. **The one in the picture:** `everything/pile/`.

### mouthful: Shoot things out
Things can fly out of your mouth or your hand. “while” says when they come.
They might say: “When I talk, BLAH BLAH BLAH flies out of my mouth”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `talk(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"from"`: where it starts: top, bottom, left, right, sides, mouth, hand or anywhere.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"while"`: they only come while this is true.

**The smallest one that works**
```json
"things": { "talk": { "picture": "chat", "size": 0.4, "from": "mouth", "every": 0.25, "speed": 0.5, "while": "mouth > 0.4" } },
"pictures": { "chat": ["BLAH", "BLAH!", "blah blah"] }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = talk(uv);                          // every word that's in the air
  return mix(camera(uv), p.rgb, p.a);
}
```

**Where it goes wrong:** Leaving out `"while"`. **What you see:** Words pour out of a shut mouth the whole time.
**Test it:** `check --show 2`. Words only where the mouth is open.
**Goes well with:** sing, shout, words. **The one in the picture:** `everything/mouthful/`.

### lasers: Shoot at things
Do something, and what's coming gets hit. “up < alien” means they did it after it came, so holding still doesn't win.
They might say: “When I raise my eyebrows, lasers shoot out of my eyes”

**Names in it**
- `brows`: How far your eyebrows are up. 0 to 1. At rest: 0.
- `eyeLeft` `eyeRight`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `zap`: seconds since it last began, 1000 if it never has.
- `hit`: seconds since it last began, 1000 if it never has.
- `alien`: seconds since it last began, 1000 if it never has.
- `alienLuck`: a new random number, 0 to 1, each time it begins.
- `"every 2"`: a moment that comes by itself: at the start of each round, and then every 2 seconds, on both phones at once.
- `"points"`: what one is worth. Under 0 takes points away.
- `"round"`: how many seconds it lasts.
- `glow(d, size)`: a soft light around a shape.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"moments": { "zap": "brows > 0.5", "hit": "zap < 0.3 and zap < alien" , "alien": "every 2" },
"points": { "hit": 1 },
"round": 20,
"pictures": { "ufo": "👾" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 at = vec2(0.2 + 0.6 * alienLuck, 0.85);                                      // a new place for each alien
  float here = step(alien, hit);                                                    // 1 until it's hit
  vec4 p = stamp_ufo(uv, at, 0.22, 0.2 * sin(time * 5.0));
  col = mix(col, p.rgb, p.a * here);
  float beam = min(segment(wide(uv), wide(eyeLeft), wide(at)), segment(wide(uv), wide(eyeRight), wide(at)));
  return col + vec3(1.0, 0.1, 0.2) * glow(beam, 0.012) * smoothstep(0.25, 0.0, zap) * 2.0;   // two lines, from the eyes
}
```

**Where it goes wrong:** Only asking if the eyebrows are up: `"hit": "brows > 0.5"`. **What you see:** Somebody who keeps them up hits everything. Ask if they went up after the alien came.
**Test it:** `check --show hit`.
**Goes well with:** brows, copy, swat. **The one in the picture:** `everything/lasers/`.

### pop: Tap to pop
Things float around, and you tap them.
They might say: “Fill the sky with bubbles with my face in them. I pop them”

**Names in it**
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `faceAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `bubbleGot`: seconds since one was caught, 1000 if never.
- `bubbleEach`: each of the twelve that can be out: `.xy` where, `.z` how wide, `.w` how far turned.
- `"tap"`: a moment for a finger or a click.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"from"`: where it starts: top, bottom, left, right, sides, mouth, hand or anywhere.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"sounds"`: when, and which one.

**The smallest one that works**
```json
"things": { "bubble": { "size": 0.28, "from": "anywhere", "every": 0.6, "speed": 0.1, "caught": "tap" } },
"sounds": { "bubbleGot": "pop" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  for (int i = 0; i < 12; i++) {                                                  // no "picture", so each is drawn here
    vec4 b = bubbleEach[i];                                                       // .xy where, .z how wide
    if (b.z <= 0.0) continue;                                                     // 0 wide: there is none
    vec2 p = (wide(uv) - wide(b.xy)) / b.z * 2.0;                                 // -1 to 1 inside the bubble
    float d = length(p);
    if (d < 1.0) col = camera(unwide(wide(faceAt) + p * 0.8 * faceWide)) + 0.6 * pow(d, 6.0);   // their face, and a light edge
  }
  return col;
}
```

**Where it goes wrong:** Making them smaller than a fingertip. **What you see:** People tap and miss, and think it's broken. 0.16 of the screen is small enough.
**Test it:** `check --show bubble`.
**Goes well with:** tap, fastest, swat. **The one in the picture:** `everything/pop/`.

### shape: Draw your own
What flies can be anything you can draw, not only a picture.
They might say: “Burning rocks fall on the dinos. Let me catch them”

**Names in it**
- `rockEach`: each of the twelve that can be out: `.xy` where, `.z` how wide, `.w` how far turned.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"spin"`: how much it turns. 0 keeps it straight.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `noise(p)`: smooth bumps, from 0 to 1.
- `rot(angle)`: turns a place: `rot(0.5) * p`.

**The smallest one that works**
```json
"things": { "rock": { "size": 0.2, "every": 0.8, "speed": 0.45, "spin": 2, "caught": "hand" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  for (int i = 0; i < 12; i++) {                                                 // never more than 12 at once
    vec4 s = rockEach[i];                                                        // .xy where, .z how wide, .w how far turned
    if (s.z <= 0.0) continue;                                                    // 0 wide: there is none
    vec2 p = (wide(uv) - wide(s.xy)) / s.z;                                      // -0.5 to 0.5 across the rock
    float tail = smoothstep(0.4, 0.0, abs(p.x) + 0.2 * p.y) * smoothstep(-0.2, 0.2, p.y) * smoothstep(1.8, 0.0, p.y);
    col += vec3(1.0, 0.45, 0.1) * tail;                                          // fire above it. It isn't turned, so it points up
    vec2 q = rot(-s.w) * p;                                                      // the rock turns
    col = mix(col, vec3(0.4, 0.27, 0.25) + 0.3 * noise(q * 8.0), smoothstep(0.02, 0.0, length(q) - 0.3 - 0.14 * noise(q * 5.0 + 3.0)));
  }
  return col;
}
```

**Where it goes wrong:** Drawing it at a size of your own instead of `s.z`. **What you see:** A caught one stays the same size and then blinks out. `s.z` shrinks to 0 by itself when one is caught.
**Test it:** `check --show rock`.
**Goes well with:** shapes, fountain, pop. **The one in the picture:** `everything/shape/`.

## Points and time

### streak: Get a streak
It counts how many you catch in a row.
They might say: “Five in a row sets me on fire. One miss, back to zero”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `halo`: the same shape, soft and wide. For a light around you. 0 to 1.
- `combo`: How many good ones in a row. 0 and up. At rest: 0.
- `hotOn`: 0 to 1 while it’s true.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"rank"`: what it's won by. See `rank`.

**The smallest one that works**
```json
"round": 25,
"rank": "streak",
"moments": { "hot": "combo >= 5" },
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": [1.0, 0.5], "caught": "mouth" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  col += vec3(1.0, 0.45, 0.1) * halo(uv) * (1.0 - person(uv)) * hotOn * 1.5;     // on fire from five in a row
  vec4 m = donut(uv);
  col = mix(col, m.rgb, m.a);
  vec4 n = number(uv, combo, vec2(0.5, 0.92), 0.2, vec3(1.0, 0.8, 0.2));         // combo: how many in a row right now
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Showing `combo` at the end. **What you see:** It says 0 after a great round, because the last one was missed. For the end, count with a moment, or show `score`.
**Test it:** `check --show hot`.
**Goes well with:** munch, record, timer. **The one in the picture:** `everything/streak/`.

### timer: Race the clock
Count down, and make the last seconds feel fast. A sound called “tick” plays by itself in the last five seconds.
They might say: “Count down from ten, then blast me off into space”

**Names in it**
- `timeLeft`: Seconds until the round ends. "round" down to 0.
- `played`: Seconds since the round began. 0 and up.
- `lateOn`: 0 to 1 while it’s true.
- `"round"`: how many seconds it lasts.
- `"sounds"`: when, and which one.

**The smallest one that works**
```json
"round": 10,
"moments": { "late": "timeLeft < 5" },
"sounds": { "tick": "tick", "end": "boom" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  col = mix(col, col * vec3(1.3, 0.6, 0.6), lateOn);                                     // redder in the last five seconds
  float beat_ = 0.3 + 0.12 * lateOn * exp(-fract(played) * 5.0);                         // and the number jumps every second
  vec4 n = number(uv, ceil(timeLeft), vec2(0.5, 0.85), beat_, vec3(1.0));
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Working out the time from `time`, like `10.0 - time`. **What you see:** The second round starts at 0. `time` goes on after “play again”. Use `timeLeft`.
**Test it:** `check --show 5`: the picture has to go red.
**Goes well with:** ending, copy, fastest. **The one in the picture:** `everything/timer/`.

### fastest: Be the fastest
First to a number, and your time is your score.
They might say: “Pop 5 balloons as fast as you can. Show my time”

**Names in it**
- `score`: Points so far. 0 and up. At rest: 0.
- `played`: Seconds since the round began. 0 and up.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `balloon(uv)`: all of them, drawn.
- `"tap"`: a moment for a finger or a click.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"from"`: where it starts: top, bottom, left, right, sides, mouth, hand or anywhere.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `seconds(uv, n, at, tall, color)`: a time, like 12.4.

**The smallest one that works**
```json
"ends": "score >= 5",
"rank": "fastest",
"things": { "balloon": { "picture": "🎈", "size": 0.22, "from": "bottom", "every": 0.7, "speed": 0.35, "caught": "tap" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 b = balloon(uv);
  vec3 col = mix(camera(uv), b.rgb, b.a);
  bool done = over < 999.0;                                                         // the round is over
  vec4 n = seconds(uv, played, done ? vec2(0.5, 0.6) : vec2(0.5, 0.92), done ? 0.35 : 0.14, vec3(1.0)); // played stops at the end
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** A number to reach that has to come exactly right, like `"score == 5"`, with things that are worth 2. **What you see:** It never ends, or `check` can't read it. Use `>=`.
**Test it:** `check`, and read “Nobody could be there before”: is that short enough to try again?
**Goes well with:** pop, race, timer. **The one in the picture:** `everything/fastest/`.

### longest: Last the longest
You have three hearts. The longer you stay in, the better.
They might say: “Throw pies at my face. Three hits and I'm out”

**Names in it**
- `bad`: How many bad ones they caught. 0 and up. At rest: 0.
- `played`: Seconds since the round began. 0 and up.
- `pie(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"points"`: what one is worth. Under 0 takes points away.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `seconds(uv, n, at, tall, color)`: a time, like 12.4.

**The smallest one that works**
```json
"ends": "bad >= 3",
"rank": "longest",
"things": { "pie": { "picture": "🥧", "size": 0.24, "every": [1.6, 0.5], "speed": [0.5, 1.1], "caught": "face", "points": -1 } },
"pictures": { "life": "❤️" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = pie(uv);
  vec3 col = mix(camera(uv), p.rgb, p.a);
  for (int i = 0; i < 3; i++) {
    vec4 h = stamp_life(uv, vec2(0.12 + 0.12 * float(i), 0.93), 0.1, 0.0);
    col = mix(col, h.rgb, h.a * step(bad + float(i) + 0.5, 3.0));                   // one heart goes for each pie
  }
  vec4 n = seconds(uv, played, vec2(0.8, 0.93), 0.1, vec3(1.0));
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Leaving it as easy as it starts. **What you see:** A good player never goes out, and the round goes on for ten minutes. Let `"every"` and `"speed"` get harder.
**Test it:** `check`, and read how long the best one lasted.
**Goes well with:** dodge, straight, stare. **The one in the picture:** `everything/longest/`.

### straight: End it your way
A round can end on anything it can see or hear. “played > 1” gives them a second to get ready.
They might say: “Time how long I can go without blinking”

**Names in it**
- `blink`: How shut your eyes are, both together. 0 to 1. At rest: 0.
- `played`: Seconds since the round began. 0 and up.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `seconds(uv, n, at, tall, color)`: a time, like 12.4.

**The smallest one that works**
```json
"ends": "blink > 0.6 and played > 1",
"rank": "longest"
```
```glsl
vec3 effect(vec2 uv) {
  bool done = over < 999.0;
  vec3 col = camera(uv) * (done ? 0.4 : 1.0);                                             // dark when it's over
  vec4 n = seconds(uv, played, vec2(0.5, 0.88), done ? 0.4 : 0.2, vec3(1.0));
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Leaving out `played > 1`. **What you see:** Some rounds are over before they start: people blink while they press go.
**Test it:** `check`, and look at the last picture of each row: it ended because somebody blinked, and the time is on it.
**Goes well with:** laugh, stare, longest. **The one in the picture:** `everything/straight/`.

### ending: A big finish
When the round is over, throw a party. A tap starts the next round by itself.
They might say: “When time’s up, throw confetti and show my score big”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `score`: Points so far. 0 and up. At rest: 0.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"sounds"`: when, and which one.
- `hash(n)`: a number from 0 to 1 that looks like chance, but is always the same for the same `n`.
- `hsv(h, s, v)`: a color of the rainbow. `h` goes round from 0 to 1.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.
- `rot(angle)`: turns a place: `rot(0.5) * p`.

**The smallest one that works**
```json
"round": 10,
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": 0.7, "caught": "mouth" } },
"sounds": { "end": "win" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 m = donut(uv);
  vec3 col = mix(camera(uv), m.rgb, m.a);
  float on = step(over, 999.0);                                                          // over: seconds since the end, 1000 before it
  for (int i = 0; i < 40; i++) {                                                         // 40 bits of paper
    float n = float(i), y = 1.1 - over * (0.25 + 0.25 * hash(n)), x = hash(n + 50.0) + 0.03 * sin(over * 4.0 + n);
    col = mix(col, hsv(hash(n + 9.0), 0.7, 1.0), on * fill(box(rot(over * 3.0 + n) * (wide(uv) - wide(vec2(x, y))), vec2(0.016, 0.009))));
  }
  float grow = 1.0 - exp(-over * 6.0);                                                   // in fast, and then it settles
  vec4 s = number(uv, score, vec2(0.5, mix(0.92, 0.6, grow * on)), mix(0.16, 0.5, grow * on), vec3(1.0));
  return mix(col, s.rgb, s.a);
}
```

**Where it goes wrong:** Using `over` without asking if it is over: `exp(-over)` is fine, `over * 0.5` isn't. **What you see:** Something flies in from far outside while they play, because `over` is 1000 until the end. Multiply by `step(over, 999.0)`.
**Test it:** `check`, and look at the last picture of each row.
**Goes well with:** record, timer, munch. **The one in the picture:** `everything/ending/`.

### record: Beat your best
It remembers your best score, so you can try to beat it. It forgets when you close the game.
They might say: “When I beat my best score, put a crown on me”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `score`: Points so far. 0 and up. At rest: 0.
- `best`: Their best score from the rounds before. 0 and up. At rest: 0.
- `beatenOn`: 0 to 1 while it’s true.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.

**The smallest one that works**
```json
"round": 15,
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": 0.7, "caught": "mouth" } },
"moments": { "beaten": "score > best and best > 0" },
"pictures": { "crown": "👑" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 m = donut(uv);
  vec3 col = mix(camera(uv), m.rgb, m.a);
  vec4 c = stamp_crown(uv, fromFace(vec2(0.0, 0.85)), faceWide, tilt);
  col = mix(col, c.rgb, c.a * beatenOn);                                          // from the moment they beat it
  vec4 n = number(uv, score, vec2(0.25, 0.92), 0.16, vec3(1.0)), b = number(uv, best, vec2(0.85, 0.92), 0.09, vec3(1.0, 0.8, 0.2));
  return mix(mix(col, n.rgb, n.a), b.rgb, b.a);                                   // their score big, the best one small
}
```

**Where it goes wrong:** Leaving out `best > 0`. **What you see:** The first point of the first round is a new record. `best` is 0 until they've finished one.
**Test it:** Play two rounds in the browser. `check` plays only one, so `best` is still 0 there and the crown never comes.
**Goes well with:** ending, streak, fastest. **The one in the picture:** `everything/record/`.

### challenge: A challenge to film
Something to try while you film yourself, with a score. Keep the number they need on the screen, so people watching know if they’ll make it.
They might say: “Make a video challenge. I eat 10 donuts before time runs out”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `score`: Points so far. 0 and up. At rest: 0.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `won`: 1 if you won, -1 if they did, 0 for a tie. -1, 0 or 1. At rest: 0 while you play.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `"kind"`: `"video"` for something people film themselves doing.

**The smallest one that works**
```json
"kind": "video",
"round": 20,
"ends": "score >= 10",
"rank": "fastest",
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": 0.8, "speed": 0.6, "caught": "mouth" } },
"pictures": { "goal": "EAT 10!", "won": "I DID IT!", "lost": "SO CLOSE!" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }

vec3 effect(vec2 uv) {
  vec3 col = put(camera(uv), donut(uv));
  if (over < 999.0) {                                                                 // the end: one word, big
    vec2 at = vec2(0.5, 0.8);
    return put(col * 0.8, score > 9.5 ? stamp_won(uv, at, 0.9, 0.0) : stamp_lost(uv, at, 0.9, 0.0));
  }
  col = put(col, stamp_goal(uv, vec2(0.5, 0.94), 0.45, 0.0));                         // what it is stays on the screen
  return put(col, number(uv, score, vec2(0.5, 0.84), 0.2, vec3(1.0)));                // and how far they are
}
```

**Where it goes wrong:** Showing the rule only at the start. **What you see:** Somebody who sees the video later doesn't know what it's about. The rule and the number stay on the screen.
**Test it:** `check`. Cover everything but one picture: can you tell what they're trying to do?
**Goes well with:** laugh, straight, copy. **The one in the picture:** `everything/challenge/`.

### laugh: Don’t laugh
A video challenge. Silly things pop up on you. Smile and you’re out.
They might say: “Make a video challenge. Try to make me laugh. If I smile, I’m out”
Made of: smile, stickers, again, straight, behind

**Names in it**
- `smile`: How big your smile is. 0 to 1. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `played`: Seconds since the round began. 0 and up.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `go`: seconds since it last began, 1000 if it never has.
- `goLuck`: a new random number, 0 to 1, each time it begins.
- `"every 2"`: a moment that comes by itself: at the start of each round, and then every 2 seconds, on both phones at once.
- `"round"`: how many seconds it lasts.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `"kind"`: `"video"` for something people film themselves doing.

**The smallest one that works**
```json
"kind": "video",
"round": 30,
"ends": "smile > 0.5 and played > 1",
"rank": "longest",
"moments": { "go": "every 3" },
"pictures": { "silly": ["🤡", "🐔", "🥸", "🦄"], "out": "YOU LAUGHED!" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec2 at = mix(fromFace(vec2(1.0, 0.2)), fromFace(vec2(0.0, 1.0)), step(0.5, goLuck));      // next to the head, or on it
  vec4 p = stamp_silly(uv, at, faceWide * 1.2, 0.3 * sin(time * 9.0), floor(goLuck * 4.0));  // another one every three seconds
  col = mix(col, p.rgb, p.a * smoothstep(2.5, 2.0, go));
  vec4 s = stamp_out(uv, vec2(0.5, 0.85), 0.9, 0.0);
  return mix(col, s.rgb, s.a * step(over, 999.0));
}
```

**Where it goes wrong:** Ending it at the smallest smile, like `smile > 0.2`. **What you see:** They're out with a straight face. A resting face can be a little over 0.
**Test it:** `check`, and look at the last picture of each row: it ended on a smile.
**Goes well with:** straight, challenge, stare. **The one in the picture:** `everything/laugh/`.

### unranked: Just for fun
No score and nobody wins. It’s only nice to play.
They might say: “Snow piles up on my head and I shake it off. No points”

**Names in it**
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `flake(uv)`: all of them, drawn.
- `flakeGot`: seconds since one was caught, 1000 if never.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"points"`: what one is worth. Under 0 takes points away.
- `"steps"`: a picture that remembers itself. It has its own file.
- `onFace(uv)`: the other way round: where this spot is, seen from between the eyes, in face widths.
- `was(uv)`: in a step: what it held a moment ago.
- `step_name(uv)`: what a step holds.

**The smallest one that works**
```json
"things": { "flake": { "picture": "❄️", "size": 0.08, "every": 0.12, "speed": 0.25, "caught": "head", "points": 0 } },
"steps": { "snow": { "file": "snow.glsl", "size": 0.05 } }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv) * vec3(0.85, 0.93, 1.05);                       // a little colder
  vec4 f = flake(uv);
  col = mix(col, f.rgb, f.a);
  float high = step_snow(vec2(0.5)).r;                                  // how much snow there is on the head
  vec2 q = onFace(uv) - vec2(0.0, 0.62);
  return mix(col, vec3(1.0), smoothstep(0.02, -0.02, q.y - high * (0.5 - q.x * q.x * 2.0)) * step(0.0, q.y) * step(abs(q.x), 0.5));
}
```
```glsl snow.glsl
vec4 effect(vec2 uv) {
  float more = flakeGot < dt * 1.5 ? 0.03 : 0.0;                        // one more flake landed
  float off = smoothstep(0.3, 0.6, abs(tilt)) * dt * 3.0;               // a tilted head shakes it off
  return vec4(clamp(was(uv).r + more - off, 0.0, 1.0));
}
```

**Where it goes wrong:** Adding a round and points to something that's only nice. **What you see:** A clock and a number that nobody asked for. Without `"round"` and `"ends"` it just goes on.
**Test it:** `check`, from left to right: the snow gets higher.
**Goes well with:** pile, tilt, clouds. **The one in the picture:** `everything/unranked/`.

### teach: Show them how
Say what to do in a few words. Valid shows it before the first go. Say what to do with your body: open, smile, grab, tap.
They might say: “I lift weights with my eyebrows. Tell people how first”

**Names in it**
- `brows`: How far your eyebrows are up. 0 to 1. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `score`: Points so far. 0 and up. At rest: 0.
- `"points"`: what one is worth. Under 0 takes points away.
- `"round"`: how many seconds it lasts.

**The smallest one that works**
```json
"how": "Raise your eyebrows to lift",
"round": 15,
"moments": { "up": "brows > 0.5" },
"points": { "up": 1 },
"pictures": { "bar": "🏋️" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = stamp_bar(uv, fromFace(vec2(0.0, 0.9 + 0.5 * brows)), faceWide * 1.2, 0.0);  // it goes up with the eyebrows
  vec3 col = mix(camera(uv), p.rgb, p.a);
  vec4 n = number(uv, score, vec2(0.12, 0.92), 0.16, vec3(1.0));
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** A `"how"` that says what the game wants, like “Win the weightlifting!”. **What you see:** People sit there and don't move. Start with what their body does: “Raise your eyebrows to lift”.
**Test it:** `check`, and show `first.jpg` to somebody who hasn't heard about it. Ask: what do you do here?
**Goes well with:** brows, noises, copy. **The one in the picture:** `everything/teach/`.

## With a friend

In the studio, your friend is pretend.

### two: Make it for two
Two people play at the same time, each on their own phone. One of you wins.
They might say: “Make it for two players”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `score`: Points so far. 0 and up. At rest: 0.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `rival`: Their score right now. 0 and up. At rest: 0.
- `won`: 1 if you won, -1 if they did, 0 for a tie. -1, 0 or 1. At rest: 0 while you play.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"players"`: 2 makes it a game with a friend.

**The smallest one that works**
```json
"players": 2,
"round": 20,
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": 0.8, "caught": "mouth" } },
"pictures": { "won": "YOU WON!", "lost": "THEY WON!", "tie": "A TIE!" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }

vec3 effect(vec2 uv) {
  vec3 col = put(camera(uv), donut(uv));
  col = put(col, number(uv, score, vec2(0.16, 0.92), 0.16, vec3(0.4, 0.8, 1.0)));   // you, always on the left
  col = put(col, number(uv, rival, vec2(0.84, 0.92), 0.16, vec3(1.0, 0.45, 0.6)));  // your friend, always on the right
  if (over > 999.0) return col;                                                     // still playing
  vec2 at = vec2(0.5, 0.65);
  return put(col, won > 0.5 ? stamp_won(uv, at, 0.9, 0.0) : won < -0.5 ? stamp_lost(uv, at, 0.9, 0.0) : stamp_tie(uv, at, 0.7, 0.0));
}
```

**Where it goes wrong:** Writing “player 1” and “player 2”. **What you see:** One of them reads it the wrong way round. The same code runs on both phones, and “you” is whoever is looking.
**Test it:** `check`. In the first row you win, in the second they do, and the third is a tie. All three ends have to be right.
**Goes well with:** ahead, moonrace, stare. **The one in the picture:** `everything/two/`.
Valid does this, so don't build it: starts you both together; sends you both the same things, in the same order; keeps both scores; ends it for both at the same time; says who won.
What you can read about the friend:
- `rival`: Your friend’s score right now.
```glsl
col = put(col, number(uv, rival, vec2(0.84, 0.91), 0.17 + 0.06 * exp(-rivalGot * 8.0), pink));
```
- `ahead`: How many you’re ahead by. It’s under 0 when you’re behind.
```glsl
float line = 0.5 + ahead * 0.05 + 0.012 * sin(uv.x * 20.0 + time * 4.0) + 0.02 * sin(time * 50.0) * exp(-rivalGot * 8.0);
vec3 col = mix(camera(uv), uv.y < line ? mine : theirs, 0.45 * (1.0 - person(uv)) + 0.12);
```
- `rivalGot`: Seconds since they scored. Use it to shake the screen when they do.
```glsl
0.02 * sin(time * 50.0) * exp(-rivalGot * 8.0)
```
- `berryRival, berryRivalGot`: For a thing called berry: how many they’ve caught, and seconds since the last one.
```glsl
vec2 at = vec2(0.25 + 0.5 * hash(berryRival * 3.1), 0.45 + 0.25 * hash(berryRival * 7.7));
smoothstep(1.5, 1.1, berryRivalGot)
```
- `scoreGlide, rivalGlide`: Both scores, sliding from one number to the next. Good for things that move.
```glsl
vec2 me = vec2(0.12, mix(0.3, 0.84, min(scoreGlide / 10.0, 1.0)));
vec2 them = vec2(0.88, mix(0.3, 0.84, min(rivalGlide / 10.0, 1.0)));
```
- `won`: 1 if you won, -1 if they did, 0 for a tie. All three have to look good.
```glsl
vec4 said = won > 0.5 ? stamp_win(uv, vec2(0.5, 0.32), 0.85 * grow, 0.05) : won < -0.5 ? stamp_lose(uv, vec2(0.5, 0.32), 0.85 * grow, 0.0) : stamp_tie(uv, vec2(0.5, 0.32), 0.5 * grow, 0.0);
```
- `rivalEnd`: How they finished: their points, or their time. It’s 0 if they never got there.
```glsl
col = put(col, seconds(uv, won < -0.5 && rivalEnd > 0.0 ? rivalEnd : played, vec2(0.5, 0.7), 0.14, vec3(1.0, 0.85, 0.3)));
```
Four ways to show a fight on one screen: tug of war (ahead), a race (race), who holds out longest (stare), covering their picture (steal). More: splat.
In the studio your friend is a pretend one for now. Playing with a real friend somewhere else comes later.

### friend: One line makes it for two
A game you already have can turn into a game for two. It needs an end, and a way to win.
They might say: “Now let me play it with a friend”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"players"`: 2 makes it a game with a friend.

**The smallest one that works**
```json
"players": 2,
"round": 15,
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": 0.8, "caught": "mouth" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = donut(uv);                        // nothing about the friend in here at all
  return mix(camera(uv), p.rgb, p.a);        // so Valid shows their number and who won, in a small label
}
```

**Where it goes wrong:** `"players": 2` in something that never ends. **What you see:** `check` says a game for two needs a way to win and an end. Add a `"round"`, or an `"ends"`.
**Test it:** `check`, and look at the last picture of each row: who won has to be there.
**Goes well with:** two, ahead, splat. **The one in the picture:** `everything/friend/`.

### ahead: Tug of war
One thing in the middle moves to whoever’s ahead.
They might say: “We pop balloons. Each pop pushes the wall at the other one”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `ahead`: How many you’re ahead by. It slides. Under 0 when you’re behind. At rest: 0.
- `balloon(uv)`: all of them, drawn.
- `"tap"`: a moment for a finger or a click.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"from"`: where it starts: top, bottom, left, right, sides, mouth, hand or anywhere.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"players"`: 2 makes it a game with a friend.

**The smallest one that works**
```json
"players": 2,
"round": 20,
"things": { "balloon": { "picture": "🎈", "size": 0.2, "from": "bottom", "every": 0.6, "speed": 0.35, "caught": "tap" } }
```
```glsl
vec3 effect(vec2 uv) {
  float line = clamp(0.5 + ahead * 0.06, 0.08, 0.92);                              // ahead glides, so the wall does too
  vec3 side = uv.x < line ? vec3(0.2, 0.5, 1.0) : vec3(1.0, 0.3, 0.45);            // blue is you, red is your friend
  vec3 col = mix(side, camera(uv), 0.35 + 0.65 * person(uv));                      // the color goes on the room, not on you
  col = mix(vec3(1.0), col, smoothstep(0.0, 0.01, abs(uv.x - line)));              // a white line between them
  vec4 b = balloon(uv);
  return mix(col, b.rgb, b.a);
}
```

**Where it goes wrong:** Moving it so little that nobody sees it, like `ahead * 0.01`. **What you see:** Somebody walking past can't tell who's winning. One point should move it by about a finger's width: 0.05.
**Test it:** `check`. In the first row the blue side has to grow, in the second the red one.
**Goes well with:** two, steal, race. **The one in the picture:** `everything/ahead/`.

### race: A race
You both move along the same track, and see who’s in front.
They might say: “Race a rabbit against a turtle. Donuts make me run”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `score`: Points so far. 0 and up. At rest: 0.
- `scoreGlide` `rivalGlide`: Both scores, sliding from one number to the next. 0 and up. At rest: 0.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `"players"`: 2 makes it a game with a friend.

**The smallest one that works**
```json
"players": 2,
"round": 25,
"ends": "score >= 8",
"rank": "fastest",
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": 0.7, "caught": "mouth" } },
"pictures": { "me": "🐰", "them": "🐢", "flag": "🏁" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }

vec3 effect(vec2 uv) {
  vec3 col = put(camera(uv), donut(uv));
  float mine = 0.1 + 0.72 * min(scoreGlide / 8.0, 1.0), theirs = 0.1 + 0.72 * min(rivalGlide / 8.0, 1.0); // 8 points is all the way
  col = put(col, stamp_flag(uv, vec2(0.92, 0.9), 0.12, 0.0));
  col = put(col, stamp_them(uv, vec2(theirs, 0.87), 0.14, 0.0));
  return put(col, stamp_me(uv, vec2(mine, 0.93), 0.14, 0.0));                                             // scoreGlide slides, score jumps
}
```

**Where it goes wrong:** A different number in `"ends"` and in the picture. **What you see:** Somebody wins in the middle of the track, or stands at the flag and nothing happens. Both are 8 here.
**Test it:** `check`. At the end of the first row the rabbit has to be at the flag.
**Goes well with:** fastest, moonrace, ahead. **The one in the picture:** `everything/race/`.

### moonrace: Race to the moon
A game with a friend. Grab stars to fly your rocket. First one to the moon wins.
They might say: “Make a game for two. Each star we grab moves our rocket up”
Made of: magic, fountain, two, race, fastest

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `score`: Points so far. 0 and up. At rest: 0.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `scoreGlide` `rivalGlide`: Both scores, sliding from one number to the next. 0 and up. At rest: 0.
- `won`: 1 if you won, -1 if they did, 0 for a tie. -1, 0 or 1. At rest: 0 while you play.
- `gold(uv)`: all of them, drawn.
- `goldGot`: seconds since one was caught, 1000 if never.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"speed"`: screen heights a second. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `"players"`: 2 makes it a game with a friend.
- `"sounds"`: when, and which one.

**The smallest one that works**
```json
"players": 2,
"round": 25,
"ends": "score >= 10",
"rank": "fastest",
"things": { "gold": { "picture": "⭐", "size": 0.16, "every": 0.6, "speed": 0.5, "caught": "hand" } },
"pictures": { "rocket": "🚀", "moon": "🌕", "won": "YOU WON!", "lost": "THEY WON!" },
"sounds": { "goldGot": "ding", "win": "win", "lose": "lose" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }

vec3 effect(vec2 uv) {
  vec3 col = mix(vec3(0.03, 0.03, 0.12), camera(uv), person(uv));                          // you, in space
  col = put(col, gold(uv));
  col = put(col, stamp_moon(uv, vec2(0.5, 0.94), 0.3, 0.0));
  col = put(col, stamp_rocket(uv, vec2(0.12, 0.1 + 0.075 * scoreGlide), 0.16, 0.785));     // yours on the left, 10 points to the moon
  col = put(col, stamp_rocket(uv, vec2(0.88, 0.1 + 0.075 * rivalGlide), 0.16, 0.785));     // theirs on the right
  if (over > 999.0) return col;
  return put(col, won > 0.5 ? stamp_won(uv, vec2(0.5, 0.65), 0.9, 0.0) : stamp_lost(uv, vec2(0.5, 0.65), 0.9, 0.0));
}
```

**Where it goes wrong:** Working out who won yourself, with `score > rival`. **What you see:** The two phones can say different things at the very end. `won` is worked out once, the same for both.
**Test it:** `check`, and look at the last picture of each row. In a tie `won` is 0: say what happens then.
**Goes well with:** race, two, fountain. **The one in the picture:** `everything/moonrace/`.

### stare: Last one standing
Whoever holds out longest wins.
They might say: “Two players stare. Whoever smiles first is out”

**Names in it**
- `smile`: How big your smile is. 0 to 1. At rest: 0.
- `played`: Seconds since the round began. 0 and up.
- `over`: Seconds since the round ended. 0 and up. At rest: 1000 while they play.
- `won`: 1 if you won, -1 if they did, 0 for a tie. -1, 0 or 1. At rest: 0 while you play.
- `"ends"`: what ends it early.
- `"rank"`: what it's won by. See `rank`.
- `"players"`: 2 makes it a game with a friend.
- `seconds(uv, n, at, tall, color)`: a time, like 12.4.

**The smallest one that works**
```json
"players": 2,
"ends": "smile > 0.5 and played > 2",
"rank": "longest"
```
```glsl
vec3 effect(vec2 uv) {
  bool done = over < 999.0;
  vec3 col = camera(uv) * (done && won < 0.0 ? 0.35 : 1.0);                          // dark for whoever smiled first
  vec4 n = seconds(uv, played, vec2(0.5, 0.9), done ? 0.3 : 0.16, vec3(1.0));
  return mix(col, n.rgb, n.a);
}
```

**Where it goes wrong:** Showing `ahead` in a game for the longest. **What you see:** The bar never moves, because `ahead` is always 0 there: nobody is ahead until somebody is out. Show the time.
**Test it:** `check`. In the first row your friend gives in first, in the second you do.
**Goes well with:** straight, laugh, two. **The one in the picture:** `everything/stare/`.

### steal: Cover their picture
The further behind you are, the less you can see. Leave enough to play with, so they can come back.
They might say: “Whoever’s behind gets slime over their picture”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `ahead`: How many you’re ahead by. It slides. Under 0 when you’re behind. At rest: 0.
- `donut(uv)`: all of them, drawn.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"players"`: 2 makes it a game with a friend.

**The smallest one that works**
```json
"players": 2,
"round": 20,
"things": { "donut": { "picture": "🍩", "size": 0.2, "every": 0.7, "caught": "mouth" } },
"colors": { "slime": "#6BE04B" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 m = donut(uv);
  vec3 col = mix(camera(uv), m.rgb, m.a);
  float behind = clamp(-ahead * 0.12, 0.0, 0.6);                                 // 0 when you're ahead, up to 0.6 of the screen
  float edge = 1.0 - behind + 0.05 * sin(uv.x * 14.0 + time) * step(0.01, behind); // it comes down from the top, in waves
  return mix(col, slime, smoothstep(0.0, 0.02, uv.y - edge));
}
```

**Where it goes wrong:** Covering the whole screen. **What you see:** Whoever is behind can't see anything to catch, and the game is over. Stop at 0.6.
**Test it:** `check`. In the second row, where you lose, the slime has to come down.
**Goes well with:** ahead, splat, two. **The one in the picture:** `everything/steal/`.

### splat: Hit your friend
What you catch lands on their screen.
They might say: “Every berry I grab splats on my friend’s screen”

**Names in it**
- `berry(uv)`: all of them, drawn.
- `berryRival`: how many your friend caught.
- `berryRivalGot`: seconds since they caught one.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"every"`: seconds until the next one. Two numbers: at the start, and at the end.
- `"caught"`: what catches it: mouth, hand, head, face or tap. Without it, nothing does.
- `"round"`: how many seconds it lasts.
- `"players"`: 2 makes it a game with a friend.
- `hash(n)`: a number from 0 to 1 that looks like chance, but is always the same for the same `n`.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.

**The smallest one that works**
```json
"players": 2,
"round": 20,
"things": { "berry": { "picture": "🫐", "size": 0.16, "every": 0.7, "caught": "hand" } }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 b = berry(uv);
  vec3 col = mix(camera(uv), b.rgb, b.a);
  vec2 at = vec2(0.2 + 0.6 * hash(berryRival), 0.35 + 0.4 * hash(berryRival + 7.0));      // berryRival: how many they've caught. A new place for each
  float d = away(uv, at) - 0.16 - 0.05 * sin(atan(uv.y - at.y, uv.x - at.x) * 7.0);       // a blob with bumps
  float on = smoothstep(1.6, 0.9, berryRivalGot);                                         // seconds since they caught one
  return mix(col, vec3(0.25, 0.15, 0.6), fill(d) * on * 0.9);
}
```

**Where it goes wrong:** Using `berryGot`, which is your own catch. **What you see:** You cover your own screen. With `Rival` in the name it's what your friend did.
**Test it:** `check`. The blobs have to come at moments when you didn't catch one.
**Goes well with:** steal, two, fountain. **The one in the picture:** `everything/splat/`.

## Words and pictures

### words: Big words
Any word, as big as you want, anywhere. Up to 24 letters. Capitals are easiest to read.
They might say: “When my jaw drops, fill the wall behind me with WHAT?!”

**Names in it**
- `mouth`: How wide your mouth is open. 0 to 1. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `gaspOn`: 0 to 1 while it’s true.
- `pic_name(q)`: the picture itself, read by its own 0 to 1, across and up.

**The smallest one that works**
```json
"moments": { "gasp": "mouth > 0.6" },
"pictures": { "what": "WHAT?!" }
```
```glsl
vec3 effect(vec2 uv) {
  float n = floor(uv.y * 8.0);                                                    // eight rows
  vec2 q = vec2(fract(uv.x * 1.5 + time * 0.2 * (mod(n, 2.0) * 2.0 - 1.0)), fract(uv.y * 8.0)); // every second row goes the other way
  vec4 p = pic_what(vec2(q.x, q.y));                                              // the word, read by its own 0 to 1
  vec3 wall = mix(vec3(0.95, 0.2, 0.3), p.rgb, p.a);
  return mix(camera(uv), wall, gaspOn * (1.0 - person(uv)));                      // on the wall, behind the player
}
```

**Where it goes wrong:** More than three words at once. **What you see:** Nobody reads it while they play. One or two words, big, and gone again.
**Test it:** `check --show gasp`.
**Goes well with:** stamps, pattern, fire. **The one in the picture:** `everything/words/`.

### stamps: Put a picture anywhere
An emoji, a word or your own drawing, at any size. Your own picture can be a png, jpg, webp or svg.
They might say: “Put me on a legendary card with five gold stars”

**Names in it**
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"pictures": { "star": "⭐", "name": "LEGENDARY" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }

vec3 effect(vec2 uv) {
  float edge = box(wide(uv), vec2(0.44, 0.82));                                          // the card's edge
  vec3 col = mix(vec3(0.85, 0.65, 0.2) * (0.7 + 0.5 * uv.y), camera(uv), fill(edge));    // gold outside, you inside
  for (int i = 0; i < 5; i++) col = put(col, stamp_star(uv, vec2(0.26 + 0.12 * float(i), 0.13), 0.11, 0.0)); // five in a row
  return put(col, stamp_name(uv, vec2(0.5, 0.2), 0.7, 0.0));                             // at, how wide, how far turned
}
```

**Where it goes wrong:** Mixing without `p.a`: `mix(col, p.rgb, 1.0)`. **What you see:** The whole screen goes black but for the picture. `p.a` says where the picture is.
**Test it:** `check`. Nothing may cover the face.
**Goes well with:** words, pattern, stickers. **The one in the picture:** `everything/stamps/`.

### pattern: Fill the wall
One picture, over and over, behind you.
They might say: “Cover the wall behind me in pizza”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `pic_name(q)`: the picture itself, read by its own 0 to 1, across and up.

**The smallest one that works**
```json
"pictures": { "pizza": "🍕" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 q = wide(uv) * 5.0 + vec2(time * 0.3, 0.0);          // five across, and they drift
  q.x += 0.5 * mod(floor(q.y), 2.0);                        // every second row is moved by half
  vec4 p = pic_pizza(fract(q));                             // fract starts again at every whole number
  vec3 wall = mix(vec3(1.0, 0.85, 0.5), p.rgb, p.a);
  return mix(wall, camera(uv), person(uv));
}
```

**Where it goes wrong:** Using `stamp_pizza` a hundred times in a loop. **What you see:** It gets slow, and `check` says so. `fract` repeats one picture for free.
**Test it:** `check`. The pieces have to be round, not squashed: use `wide(uv)`, not `uv`.
**Goes well with:** stamps, words, behind. **The one in the picture:** `everything/pattern/`.

### shapes: Draw shapes
Circles, boxes, hearts, stars and lines. Sharp or glowing.
They might say: “Draw a heart, a star and a line that glows”

**Names in it**
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.
- `glow(d, size)`: a soft light around a shape.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"colors": { "red": "#FF3B5C", "gold": "#FFD23F" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv) * 0.6;
  vec2 p = wide(uv);                                                         // the middle of the screen is 0, 0
  col = mix(col, red, fill(heart(p - vec2(-0.25, 0.55), 0.14)));             // sharp: fill
  col = mix(col, gold, fill(star(p - vec2(0.25, 0.55), 0.14)));
  float d = segment(p, vec2(-0.35, 0.3), vec2(0.35, 0.3 + 0.05 * sin(time)));
  return col + vec3(0.3, 0.9, 1.0) * glow(d - 0.004, 0.02);                  // glowing: glow, and add it
}
```

**Where it goes wrong:** Forgetting `wide(uv)`. **What you see:** Hearts and stars come out too tall. Shapes are measured in screen widths.
**Test it:** `check`.
**Goes well with:** glow, shape, stamps. **The one in the picture:** `everything/shapes/`.

## You and your room

### behind: Change the background
It can tell you apart from the room. It works best with some light on you.
They might say: “Put a sunset behind me”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `glow(d, size)`: a soft light around a shape.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  vec3 sky = mix(vec3(1.0, 0.55, 0.25), vec3(0.35, 0.2, 0.55), uv.y);         // orange below, purple above
  sky += vec3(1.0, 0.8, 0.4) * glow(away(uv, vec2(0.7, 0.4)) - 0.08, 0.12);   // a low sun
  return mix(sky, camera(uv), person(uv));                                    // person is 1 on you, 0 on the room
}
```

**Where it goes wrong:** A flat color. **What you see:** You look cut out and stuck on. Give it a gradient, something that moves, and light from one side.
**Test it:** `check`, and look at the hair: that's where it's hardest.
**Goes well with:** beach, glow, blurry. **The one in the picture:** `everything/behind/`.

### beach: Beach day
A look. Sunglasses and a beach. Smile, and dolphins jump.
They might say: “Put me on a beach. When I smile, dolphins jump behind me”
Made of: behind, stickers, smile

**Names in it**
- `smile`: How big your smile is. 0 to 1. At rest: 0.
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `grin`: seconds since it last began, 1000 if it never has.

**The smallest one that works**
```json
"pictures": { "shades": "🕶️", "dolphin": "🐬" },
"moments": { "grin": "smile > 0.5" }
```
```glsl
vec3 put(vec3 col, vec4 p) { return mix(col, p.rgb, p.a); }

vec3 effect(vec2 uv) {
  vec3 back = mix(vec3(0.7, 0.92, 1.0), vec3(0.2, 0.6, 0.95), uv.y);                       // sky
  float wave = 0.42 + 0.008 * sin(uv.x * 30.0 + time * 2.0);
  float t = min(grin, 1.4), up = 0.36 * sin(t / 1.4 * PI);                                  // up and back down in 1.4 seconds
  back = put(back, stamp_dolphin(uv, vec2(0.15 + 0.5 * t, 0.36 + up), 0.3, 0.6 - t));       // behind the water and behind you
  back = mix(back, vec3(0.05, 0.5, 0.65) + 0.05 * sin(uv.y * 120.0 + time * 3.0), step(uv.y, wave));
  back = mix(back, vec3(0.95, 0.85, 0.6), smoothstep(0.22, 0.2, uv.y));                     // sand
  vec3 col = mix(back, camera(uv) * vec3(1.08, 1.0, 0.9), person(uv));                      // you, in warm light
  return put(col, stamp_shades(uv, fromFace(vec2(0.0)), faceWide * 1.1, tilt));
}
```

**Where it goes wrong:** Leaving the player as gray as their room. **What you see:** They don't belong there. Give them a little of the place's light: `camera(uv) * vec3(1.08, 1.0, 0.9)`.
**Test it:** `check --show grin`.
**Goes well with:** behind, stickers, smile. **The one in the picture:** `everything/beach/`.

### blurry: Blur the room
You stay sharp, and the room goes soft.
They might say: “Blur everything behind me”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `"sliders"`: a name, and `[least, most, start]`.
- `cameraSoft(uv, how)`: the camera, blurred. 0 is sharp, 1 is very soft.

**The smallest one that works**
```json
"sliders": { "soft": [0, 1, 0.6] }
```
```glsl
vec3 effect(vec2 uv) {
  return mix(cameraSoft(uv, soft), camera(uv), person(uv));   // the room soft, you sharp
}
```

**Where it goes wrong:** Blurring by reading the camera many times in a loop. **What you see:** It gets slow. `cameraSoft` does it in one go.
**Test it:** `check`.
**Goes well with:** behind, glow, near. **The one in the picture:** `everything/blurry/`.

### glow: Glow
A light around you, in any color.
They might say: “Give me a glowing outline”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `halo`: the same shape, soft and wide. For a light around you. 0 to 1.

**The smallest one that works**
```json
"colors": { "light": "#7DF9FF" }
```
```glsl
vec3 effect(vec2 uv) {
  float rim = halo(uv) * (1.0 - person(uv));                      // halo is your shape, soft and wide. Without you, it's the edge
  float pulse = 0.8 + 0.2 * sin(time * 3.0);                      // it breathes, slowly
  return camera(uv) * 0.6 + light * rim * 1.8 * pulse;            // the room is darker, so the light shows
}
```

**Where it goes wrong:** A glow on a bright picture. **What you see:** You hardly see it. Make the room darker first.
**Test it:** `check`. The light has to be all the way round, on every one of the three.
**Goes well with:** behind, both, streak. **The one in the picture:** `everything/glow/`.

### invisible: Turn invisible
It shows the room where you are, so you look like glass. Step out of the picture for a second, so it can see the room.
They might say: “Make me invisible, like glass”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `halo`: the same shape, soft and wide. For a light around you. 0 to 1.
- `room(uv)`: the room without the person.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  float rim = halo(uv) * (1.0 - halo(uv)) * 4.0 * person(uv);     // only near your edge
  vec2 bend = vec2(0.02 * rim, 0.0);                              // glass bends what's behind it
  vec3 glass = room(uv + bend) + 0.25 * rim;                      // room is the picture without you
  return mix(camera(uv), glass, person(uv));
}
```

**Where it goes wrong:** Trying it before the camera has seen the empty room. **What you see:** You see a blurry guess where you are. Step out of the picture for a second.
**Test it:** `check`. Then try it yourself, and step out once.
**Goes well with:** gone, ghosts, behind. **The one in the picture:** `everything/invisible/`.

### ghosts: See the past
It keeps the last two seconds, so your old moves can follow you. 1.9 seconds is as far back as it goes.
They might say: “Make ghosts of me that copy my moves a bit later”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `past(uv, ago)`: the camera this many seconds ago, up to 1.9.
- `pastPerson(uv, ago)`: where the person was then.
- `hsv(h, s, v)`: a color of the rainbow. `h` goes round from 0 to 1.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  for (int i = 3; i >= 1; i--) {                                          // three ghosts, the oldest first
    float ago = float(i) * 0.5;                                           // half a second, 1 second, 1.5
    vec2 q = uv + vec2(0.06 * float(i), 0.0);                             // each a little further to the side
    vec3 old = past(q, ago) * hsv(float(i) * 0.3, 0.5, 1.2);              // in its own color
    col = mix(col, old, pastPerson(q, ago) * 0.5);
  }
  return mix(col, camera(uv), person(uv));                                // you go in front
}
```

**Where it goes wrong:** Asking for more than 1.9 seconds ago. **What you see:** Nothing older ever comes: `past(uv, 5.0)` is the same as `past(uv, 1.9)`.
**Test it:** `check`, and look for the older face in the ghosts.
**Goes well with:** copies, invisible, tunnel. **The one in the picture:** `everything/ghosts/`.

### tunnel: Endless tunnel
It can draw on top of what it just drew.
They might say: “Make a tunnel behind me that never ends”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `before(uv)`: the last picture this drew.
- `rot(angle)`: turns a place: `rot(0.5) * p`.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  vec2 q = unwide(rot(0.04) * wide(uv) * 1.06);        // a little bigger and a little turned
  vec3 deep = before(q) * vec3(0.92, 0.95, 1.0);       // before is the last picture this drew. It gets darker the further in
  return mix(deep, camera(uv), person(uv));
}
```

**Where it goes wrong:** Not making it any darker. **What you see:** After a few seconds it's a white or gray mess. Multiply by a little under 1.
**Test it:** `check`, from left to right: it has to look the same in the last picture as in the third.
**Goes well with:** ghosts, copies, behind. **The one in the picture:** `everything/tunnel/`.

### copies: More of you
Show yourself as many times as you like.
They might say: “Make four of me, each in a different color”

**Names in it**
- `hsv(h, s, v)`: a color of the rainbow. `h` goes round from 0 to 1.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  vec2 cell = floor(uv * 2.0);                                       // which of the four quarters
  vec2 q = fract(uv * 2.0);                                          // the place inside it, 0 to 1 again
  vec3 tint = hsv((cell.x + cell.y * 2.0) * 0.25, 0.6, 1.3);
  return camera(q) * tint;
}
```

**Where it goes wrong:** More copies than anybody can see, like 10 across. **What you see:** Nobody finds themselves. Four, five or nine is plenty.
**Test it:** `check`. A face in every quarter, and none cut off.
**Goes well with:** colors, ghosts, fingers. **The one in the picture:** `everything/copies/`.

### colors: Change the colors
Take the color out, or bring it back.
They might say: “Make it black and white. When I smile, bring the color back”

**Names in it**
- `smile`: How big your smile is. 0 to 1. At rest: 0.
- `faceAt`: Where each one is on the screen. topAt is the top of your forehead. 0 to 1 across, 0 to 1 up.
- `grin`: seconds since it last began, 1000 if it never has.
- `grinOn`: 0 to 1 while it’s true.
- `luma(c)`: how light a color is, 0 to 1.

**The smallest one that works**
```json
"moments": { "grin": "smile > 0.5" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 col = camera(uv);
  vec3 gray = vec3(luma(col));                                          // luma is how light a spot is: only that is black and white
  float edge = away(uv, faceAt) - grinOn * min(grin, 1.5) * 1.5;        // a circle that grows from the face when they smile
  return mix(col, gray, smoothstep(-0.05, 0.05, edge));                 // color inside it, gray outside
}
```

**Where it goes wrong:** Colors that only work on light skin. **What you see:** A darker face is one dark patch with nothing in it. Look at all three people in `look.jpg`.
**Test it:** `check --show grin`. Eyes, nose and mouth have to be clear on every face.
**Goes well with:** copies, paint, clouds. **The one in the picture:** `everything/colors/`.

### clouds: Outer space
Smoke, clouds, fire and stars are all made from the same few tricks.
They might say: “Make everything but my face out of outer space”

**Names in it**
- `faceArea`: that part of the face. 0 to 1.
- `fbm(p)`: soft clouds, from 0 to about 1.
- `hash(n)`: a number from 0 to 1 that looks like chance, but is always the same for the same `n`.

**The smallest one that works**
```glsl
vec3 effect(vec2 uv) {
  vec2 p = wide(uv) * 2.0;
  float smoke = fbm(p + vec2(time * 0.05, 0.0));                                 // soft clouds that drift
  vec3 space = mix(vec3(0.02, 0.02, 0.1), vec3(0.5, 0.15, 0.6), smoke * smoke);
  vec2 cell = floor(wide(uv) * 60.0);                                            // a grid of small squares
  space += step(0.985, hash(cell)) * (0.6 + 0.4 * sin(time * 2.0 + hash(cell) * 40.0)); // a star in a few of them
  return mix(space, camera(uv), faceArea(uv));                                   // only the face is left
}
```

**Where it goes wrong:** Stars made with `hash(time)`. **What you see:** They jump to new places 60 times a second, and it flickers. Use the place, not the time.
**Test it:** `check`, and read how many times it flashes: 0 is right.
**Goes well with:** colors, behind, unranked. **The one in the picture:** `everything/clouds/`.

## Change it

### again: Change by itself
Something can happen every few seconds, or on the beat.
They might say: “Every two seconds, put me somewhere new, like the moon”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `next`: seconds since it last began, 1000 if it never has.
- `nextCount`: how many times so far.
- `"every 2"`: a moment that comes by itself: at the start of each round, and then every 2 seconds, on both phones at once.
- `hsv(h, s, v)`: a color of the rainbow. `h` goes round from 0 to 1.

**The smallest one that works**
```json
"moments": { "next": "every 2" },
"pictures": { "place": ["🌋", "🏝️", "🌕", "🏙️"] }
```
```glsl
vec3 effect(vec2 uv) {
  float which = mod(nextCount - 1.0, 4.0);                                   // 0, 1, 2, 3 and round again
  vec4 p = stamp_place(uv, vec2(0.5, 0.6), 1.3, 0.0, which);
  vec3 back = mix(hsv(which * 0.25, 0.5, 0.7), p.rgb, p.a);
  float white = exp(-next * 6.0) * 0.6;                                      // a soft light as it changes
  return mix(back, camera(uv), person(uv)) + white;
}
```

**Where it goes wrong:** Changing it several times a second. **What you see:** It flashes, and that can make people ill. Two seconds is fast enough.
**Test it:** `check --show next`.
**Goes well with:** loud, pick, behind. **The one in the picture:** `everything/again/`.

### slider: Add a slider
Drag it to change your game while it runs. The three numbers are the smallest, the biggest and where it starts.
They might say: “Give me a slider for how big my head is”

**Names in it**
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"sliders"`: a name, and `[least, most, start]`.

**The smallest one that works**
```json
"sliders": { "size": [0.5, 2.5, 1.2] },
"pictures": { "crown": "👑" }
```
```glsl
vec3 effect(vec2 uv) {
  vec4 p = stamp_crown(uv, fromFace(vec2(0.0, 0.7 + 0.2 * size)), faceWide * size, tilt);  // size is the slider
  return mix(camera(uv), p.rgb, p.a);
}
```

**Where it goes wrong:** Limits that break it, like `[0, 50, 1]`. **What you see:** One small pull and the crown is gone, or it fills the screen. The two ends should both still look good.
**Test it:** `check` uses the starting number. Drag it to both ends in the browser.
**Goes well with:** swatch, stickers, blurry. **The one in the picture:** `everything/slider/`.

### swatch: Pick your colors
Name a color, and you can change it any time. Up to eight sliders and colors together.
They might say: “Let me pick the color of the wall”

**Names in it**
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `noise(p)`: smooth bumps, from 0 to 1.

**The smallest one that works**
```json
"colors": { "wall": "#2A9D8F" }
```
```glsl
vec3 effect(vec2 uv) {
  vec3 back = wall * (0.7 + 0.5 * uv.y);                           // wall is the color they picked, darker at the bottom
  back += 0.08 * noise(wide(uv) * 6.0 + time * 0.2);               // a little life in it
  return mix(back, camera(uv), person(uv));
}
```

**Where it goes wrong:** Writing the color in `effect.glsl` too. **What you see:** They pick another one and only half of it changes. Use the name everywhere.
**Test it:** `check`. Then pick white and black in the browser: both have to work.
**Goes well with:** slider, behind, glow. **The one in the picture:** `everything/swatch/`.

### tap-sliders: Play with the numbers
Change a number or a color while the game runs.
They might say: “A sausage dog keeps a ball up. Let me change how long the dog is”

**Names in it**
- `slider.name`: what the slider is at right now.
- `color.name`: the color they picked.

**The smallest one that works**
```json game.json
"round": 25,
"moves": { "tap": "The ball" },
"sliders": { "speed": [120, 500, 260], "size": [24, 60, 40] },
"colors": { "ball": "#FF5C8A", "wall": "#2B3A67" }
```
```js game.js
const b = { x: 180, y: 300, vx: 1, vy: 1 };

function update() {
  b.x += b.vx * slider.speed / 60;                              // the slider is how much it goes in a second
  b.y += b.vy * slider.speed / 60;
  if (b.x < slider.size || b.x > 360 - slider.size) b.vx = -b.vx;
  if (b.y < 70 + slider.size || b.y > 640 - slider.size) b.vy = -b.vy;
  b.x = clamp(b.x, slider.size, 360 - slider.size);             // so it can't get stuck when they pull the slider
  b.y = clamp(b.y, 70 + slider.size, 640 - slider.size);
}
function tap(x, y) {
  const hit = hits({ x, y, r: 10 }, { x: b.x, y: b.y, r: slider.size });
  me.score = Math.max(0, me.score + (hit ? 1 : -1));
  sound(hit ? 'pop' : 'wrong');
  if (hit) { b.x = random(80, 280); b.y = random(150, 560); }
}
function draw() { sky(color.wall, '#0F1530'); circle(b.x, b.y, slider.size, color.ball); }
function pretend(hand, skill) { if (hand.luck() < 0.02 + skill * 0.03) hand.tap(b.x, b.y); }
```

**Where it goes wrong:** Reading it once at the top: `const fast = slider.speed`. **What you see:** Pulling the slider changes nothing until the next round. Read `slider.speed` where you use it.
**Test it:** `check` uses the starting numbers. Pull each slider to both ends in the browser.
**Goes well with:** tap-juice, tap-shapes, tap-looks. **The one in the picture:** `everything/tap-sliders/`.

## Spend aura

In the studio, the aura is pretend.

### hat: A pet to get
People can get another pet for 100 aura. Valid shows the price and asks first. A look can cost 50, 100 or 200. Those are the only prices.
They might say: “A chicken on my head. Let people get a dragon for 100 aura”

**Names in it**
- `tilt`: How far your head leans. 0.5 is about 30 degrees. About -1 right to 1 left. At rest: 0.
- `faceWide`: How much of the screen’s width your face takes up. 0 to 1. At rest: about 0.35.
- `crownOn`: 1 for somebody who has the look on.
- `"looks"`: other ways it can look, with a title and a price.

**The smallest one that works**
```json
"looks": { "crown": { "title": "Gold crown", "price": 100 } },
"pictures": { "top": "🎩", "gold": "👑" }
```
```glsl
vec3 effect(vec2 uv) {
  vec2 at = fromFace(vec2(0.0, 0.85));
  vec4 hat = stamp_top(uv, at, faceWide * 1.3, tilt), crown_ = stamp_gold(uv, at, faceWide * 1.1, tilt);
  vec4 p = mix(hat, crown_, crownOn);                               // crownOn is 1 for somebody who has the look on
  return mix(camera(uv), p.rgb, p.a);
}
```

**Where it goes wrong:** Making the game better with the look on: more points, or a bigger net. **What you see:** People who don't buy it feel cheated. A look is only how it looks. Moments, `"points"` and `"ends"` can't even read it.
**Test it:** `check --show crown`. The first picture is without it, the others with it.
**Goes well with:** trail, stickers, slider. **The one in the picture:** `everything/hat/`.

### trail: A trail to get
The line behind you turns into a rainbow for people who have the look. It’s only for how things look. Aura can’t buy points, more tries or a surprise. Six looks is the most a game can have.
They might say: “I fly a plane with my finger. Rainbow trail for 50 aura”

**Names in it**
- `hand1Seen`: 1 while it sees that hand. 0 or 1. At rest: 0.
- `tip1`: Where the tip of the pointing finger is. 0 to 1 across, 0 to 1 up.
- `tip1Last`: Where that fingertip was a moment ago. Draw a line between the two. 0 to 1 across, 0 to 1 up.
- `rainbowOn`: 1 for somebody who has the look on.
- `"size"`: how wide it is. 1 is as wide as the screen.
- `"steps"`: a picture that remembers itself. It has its own file.
- `"looks"`: other ways it can look, with a title and a price.
- `was(uv)`: in a step: what it held a moment ago.
- `step_name(uv)`: what a step holds.
- `hsv(h, s, v)`: a color of the rainbow. `h` goes round from 0 to 1.
- `fill(d)`: a hard edge: 1 inside a shape, 0 outside.
- `circle(p, r)`, `box(p, half)`, `heart(p, r)`, `star(p, r)`, `segment(p, a, b)`: how far a spot is from the edge of a shape. Under 0 is inside.

**The smallest one that works**
```json
"looks": { "rainbow": { "title": "Rainbow trail", "price": 50 } },
"steps": { "ink": { "file": "ink.glsl", "size": 0.5 } }
```
```glsl
vec3 effect(vec2 uv) {
  float line = step_ink(uv).r;
  vec3 paint = mix(vec3(1.0), hsv(uv.x + uv.y + time * 0.2, 0.7, 1.0), rainbowOn);   // white, or a rainbow with the look on
  return mix(camera(uv), paint, line);
}
```
```glsl ink.glsl
vec4 effect(vec2 uv) {
  float d = segment(wide(uv), wide(tip1Last), wide(tip1));
  float now = fill(d - 0.014) * hand1Seen;
  return vec4(max(was(uv).r - dt * 0.15, now), 0.0, 0.0, 1.0);                       // the line fades after a few seconds
}
```

**Where it goes wrong:** A look that's hard to see, like a slightly lighter white. **What you see:** Somebody pays and sees no difference. `check` says so if nothing changes at all. In a game, keep the size and the place the same: a bigger ball is easier to catch, and that isn't fair.
**Test it:** `check --show rainbow`.
**Goes well with:** hat, fingerpaint, swatch. **The one in the picture:** `everything/trail/`.

### tap-looks: Looks in a tap game
The rope turns gold for people who have the look. A look never changes who wins.
They might say: “Let people get a gold rope for 50 aura in my jump rope game”

**Names in it**
- `jump`: How high you’ve jumped. 0 on the floor to 1 for a big jump. At rest: 0.
- `person`: you, all of you that’s in the picture. Arms and shoulders too. 0 to 1.
- `body(x, y, w, h)`: something that falls and lands. `.jump(640)`, `.vx`, `.move({…})`, and then `.standing`, `.landed`, `.bumped`, `.top`, `.bottom`.
- `person(x, floor, tall, { pose, way, shirt })`: `x` and `floor` are where the feet are. The poses are stand, run, jump, slide, trip, ride, cheer and sad.
- `lose()`: this player is out.
- `wearing`: the name of the look that's on, or null.

**The smallest one that works**
```json game.json
"round": 40,
"moves": { "tap": "Jump" },
"looks": { "gold": { "title": "Gold rope", "price": 50 } }
```
```js game.js
const kid = body(180, 440, 40, 70);
let turn = 0, speed = 3;                                        // where the rope is, all the way round is 6.28

function tap() { kid.jump(560); }
function update() {
  kid.move({ floor: 520 });
  const before = turn;
  turn += speed / 60;
  speed += 0.05 / 60;
  if (Math.floor(before / 6.28) === Math.floor(turn / 6.28)) return;   // not under the feet yet
  if (kid.standing) { sound('bump'); lose(); return; }
  me.score += 1;
  sound('jump');
}
function draw() {
  sky('#B8F2E6', '#FFF5D6');
  box(180, 580, 360, 120, '#8AC926');
  const y = 300 + Math.cos(turn) * 225;                         // at the bottom when it's under the feet
  person(kid.x, kid.bottom, 100, { pose: kid.standing ? 'stand' : 'jump' });
  shape([[40, 400], [180, y], [320, 400], [320, 406], [180, y + 8], [40, 406]], wearing === 'gold' ? '#FFD23F' : '#8D5A97');   // only the color changes
}
function pretend(hand, skill) { const left = 6.28 - turn % 6.28; if (kid.standing && left < speed * 0.25) hand.tap(180, 400); }
```

**Where it goes wrong:** A look that makes it easier, like a slower rope. **What you see:** It isn't fair to whoever hasn't got it. Only colors, hats, trails and shapes.
**Test it:** `check`. Then put it on in the studio and look at the difference.
**Goes well with:** tap-sliders, tap-jump, tap-people. **The one in the picture:** `everything/tap-looks/`.
