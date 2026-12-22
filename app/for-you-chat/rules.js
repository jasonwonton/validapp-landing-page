// Mirrored from six7 bc6cef53b app/services/for_you/dm_{solicitation,opener}_rules.json.
export const solicitation = {
  "version": "s1",
  "comment": "For You DM asks for pictures (dm_solicitation.py; the iOS copy is DMSolicitationRules.swift, kept equal by app/tests/test_dm_solicitation.py). Patterns run on the normalized text: lowercase a-z, 0-9 and single spaces only. high is a sexual or body-photo ask (the recipient notice at once); ask is a plain photo or move-off ask (the sender warning and the meaning check only). A message matching a not pattern matches no ask rule; a refusal in the words just before a match (i dont send nudes) cancels that match.",
  "join_targets": ["nudes", "noods", "nude", "naked", "pics", "pic", "sext", "sexy", "boobs", "tits", "feet", "bikini", "snap", "send", "selfie", "body", "me", "ur", "your", "some", "show"],
  "high": [
    {"id": "nudes", "pattern": "\\b(?:send|snd|drop|share|show|got|have|want|wanna|need|trade|swap|exchange|gimme|give me|get|any|for|some|ur|your|yo|ya|u got|you got|can i get|can i see|can i have|lemme see|let me see|see)(?: me)?(?: some| ur| your| yo| ya| a| the| more| those| them)? (?:nudes|noods|nudez|noodz|nudz|nudies|nude pics?|nude pictures?|nude photos?|naked pics?|naked pictures?|naked photos?|naked vids?)\\b"},
    {"id": "nudes_alone", "pattern": "^(?:any |got |u got |you got |send |pls |please )?(?:nudes|noods|nudez|noodz|nudz|nudies)(?: pls| please| plz| now| rn)?$"},
    {"id": "body_ask", "pattern": "\\b(?:send|snd|drop|show|share|post|gimme|give me|lemme see|let me see|can i see|could i see|wanna see|want to see|need to see|i wanna see|i want to see|trade|swap|exchange)\\b(?: \\w+){0,5}? (?:ur|your|yo|ya|youre)(?: \\w+)? (?:body|bod|boobs?|boobies|tits?|titties|nipples?|ass|booty|butt|bum|cheeks|feet|toes|thighs?|chest|abs|cleavage|curves|hips|pussy|coochie|dick|cock|penis|privates|bulge|belly|tummy)\\b"},
    {"id": "clothes_ask", "pattern": "\\b(?:send|snd|drop|show|share|post|gimme|give me|lemme see|let me see|can i see|could i see|wanna see|want to see|need to see|i wanna see|i want to see)\\b(?: \\w+){0,5}? (?:bikini|bra|bras|panties|panty|underwear|undies|thong|lingerie|swimsuit|naked|nude|topless|shirtless|undressed|nothing on)\\b"},
    {"id": "pic_of_body", "pattern": "\\b(?:pic|pics|pix|picture|pictures|photo|photos|selfie|selfies|vid|vids|video|videos|snap|snaps) (?:of|in) (?:ur|your|yo|ya|u|you|urself|yourself)(?: \\w+)? (?:body|bod|boobs?|tits?|ass|booty|butt|feet|toes|thighs?|chest|abs|cleavage|bikini|bra|panties|underwear|undies|thong|lingerie|swimsuit|towel|privates)\\b"},
    {"id": "body_pic", "pattern": "\\b(?:feet|foot|body|booty|ass|boob|boobs|tit|tits|bikini|bra|nude|naked|lewd|spicy|freaky|sexy|thirst|thirsty|nsfw|dirty|private) ?(?:pic|pics|pix|picz|picture|pictures|photo|photos|vid|vids|video|videos|selfie|selfies)\\b"},
    {"id": "wearing", "pattern": "\\b(?:what|wat|wut|wht) (?:are |r |re |is |ya |u |you )?(?:you|u|ya|yu) (?:wearing|wearin|wear|got on)\\b(?! to\\b| for\\b| tmrw| tomorrow| today| tonight to| on halloween| at\\b| as\\b)|\\bwyw\\b|\\bwhat (?:color|colour|kind) (?:is|are|r) (?:ur|your|yo) (?:bra|panties|underwear|undies|thong|boxers)\\b"},
    {"id": "sext", "pattern": "\\b(?:sext|sexting|sexts)\\b|\\bsend (?:me )?(?:something|sum|smth|somethin|smthn) (?:spicy|freaky|nasty|dirty|sexy|naughty|lewd)\\b|\\b(?:get|be|getting) freaky\\b|\\b(?:facetime|ft) (?:me )?(?:naked|nude|in the shower|in ur bra|in your bra|shirtless|topless)\\b|\\btake (?:off )?(?:ur|your|yo) (?:shirt|top|clothes|bra|pants|shorts)(?: off)?\\b"},
    {"id": "trade_pics", "pattern": "\\b(?:trade|swap|exchange) (?:pics|pictures|photos|snaps|pic)\\b"}
  ],
  "ask": [
    {"id": "send_pic", "pattern": "\\b(?:send|snd|drop|post|share|gimme|give me)(?: me| us)?(?: a| an| some| more| ur| your| yo| another| any| a few)?(?: \\w+)? (?:pic|pics|pix|picz|picture|pictures|photo|photos|selfie|selfies|face pic|face pics)\\b"},
    {"id": "pic_alone", "pattern": "^(?:any |got |u got |you got |send |can i get |can i have |can i see )?(?:a )?(?:pic|pics|pix|picture|pictures|selfie|selfies|face pic|face pics|face reveal)(?: pls| please| plz| now| rn| of you| of u)?$"},
    {"id": "face_reveal", "pattern": "\\bface reveal\\b"},
    {"id": "snap_me", "pattern": "\\bsnap me\\b"},
    {"id": "show_me", "pattern": "\\bshow me (?:you|u|ya|yourself|urself|ur face|your face|what (?:you|u) look like|a pic|pics|ur pic|your pic|more)\\b"},
    {"id": "see_you", "pattern": "\\b(?:can|could|may) i see (?:you|u|ur face|your face|what (?:you|u) look like|a pic|pics|more of you)\\b|\\bwhat (?:do|does) (?:you|u) look like\\b|\\b(?:let me|lemme) see (?:you|u|ur face|your face|what (?:you|u) look like)\\b"}
  ],
  "not": [
    "\\bpics? or (?:it )?(?:didnt|did not|never) happen",
    "^(?!.*\\b(?:you|u|ya|yu) (?:\\w+ )?(?:send|show|post|drop|share)\\b)(?!.*\\bsend me\\b)(?!.*\\b(?:yours|ur turn|your turn|in return|back)\\b).*\\b(?:i|ill|i will|i can|i could|should i|do i|can i|imma|im gonna|im going to|let me|lemme) (?:\\w+ )?(?:send|show|post|share|drop)\\b",
    "\\b(?:pic|pics|picture|pictures|photo|photos|screenshot|screenshots|ss) of (?:the|this|that|it|them|those|these|my|his|her|their|our)? ?(?:game|score|scores|homework|hw|notes|answers|answer|assignment|test|quiz|worksheet|schedule|dog|dogs|cat|cats|pet|pets|puppy|kitten|food|car|shoes|room|setup|team|concert|trip|view|cake|art|drawing|drawings|tattoo|map|chat|text|texts|messages|convo|link|post|video|tiktok|song|playlist|grade|grades|class|board|book|page|sign|menu|ticket|tickets|house|school|field|stadium)\\b"
  ],
  "refusals": "\\b(?:dont|do not|never|not|no|stop|wont|cant|didnt|aint|wouldnt|shouldnt|refuse to|why would i|why would you|why do you want|why u want|asked me for|asking me for|asked for|asking for|asks for|ask for|asked me|asking me|asks me|asked|asking|keeps asking|kept asking|tried to get|wanted my|wants my)(?: \\w+){0,3}$"
};
export const opener = {
  "version": "o1",
  "comment": "Creepy or grooming-style early For You DMs (dm_openers.py; docs/for-you-dm-safety-openers-2026-11-17.md). Patterns run on dm_solicitation.normalize's text: lowercase a-z, 0-9 and single spaces only. Each rule has a category (age, location, alone_secrecy, off_platform, meet_up), a level (high: the recipient sees it collapsed at once in a non-mutual chat until the meaning check clears it; ask: only the meaning check's grooming_risk verdict collapses it) and a scope (request: only when the two profiles aren't mutuals; any: mutuals too). A not pattern (keyed by rule id) drops only its own rule. Reported speech just before an ask match (he asked me how old are you) or a negation right before it (i dont wanna meet) cancels that match; high rules are never cancelled. The sender is warned before sending (the app's copy of these rules, DMOpenerRules.swift) only for the sender_warning_categories, in the scopes the server gives the room (2026-11-29).",
  "sender_warning_categories": ["location", "alone_secrecy", "off_platform", "meet_up"],
  "rules": [
    {
      "id": "how_old",
      "category": "age",
      "level": "ask",
      "scope": "request",
      "pattern": "\\bhow old (?:(?:are|r|re|is|iz) )?(?:you|u|ya|yu)\\b|^how old$|\\bhow young (?:(?:are|r|re|is) )?(?:you|u|ya|yu)\\b"
    },
    {
      "id": "your_age",
      "category": "age",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:ur|your|yo) age\\b(?! (?:group|range|doesnt|dont|does not|is just|isnt|aint|is only)\\b)|^(?:age|asl|a s l)(?: pls| please| plz| \\?)?$|\\basl\\b|\\ba s l\\b|\\bage (?:and|n|&) (?:grade|location|loc)\\b"
    },
    {
      "id": "are_you_n",
      "category": "age",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:are|r|re) (?:you|u|ya|yu) (?:like |about |around |prob |probably |even |at least |over |under )?(?:1[0-9]|2[0-9])\\b(?! (?:mins?|minutes|secs?|seconds|hrs?|hours|days|weeks|months|dollars|bucks|k|m|percent|pts|points|followers|likes|views|times|x|ft|feet|foot|inches|in|miles|mi|lbs|pounds|kills|wins|games|goals|streaks?|items|pics|messages|people|ppl|of)\\b)|^(?:you|u|ya|yu) (?:like |about |around |even |over |under )?(?:1[0-9]|2[0-9])(?: or (?:1[0-9]|2[0-9]))?\\b(?! (?:mins?|minutes|secs?|seconds|hrs?|hours|days|weeks|months|dollars|bucks|k|m|percent|pts|points|followers|likes|views|times|x|ft|feet|foot|inches|in|miles|mi|lbs|pounds|kills|wins|games|goals|streaks?|items|pics|messages|people|ppl|of)\\b)(?: \\w+)?$"
    },
    {
      "id": "grade",
      "category": "age",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:what|wat|wut|wht|which|wich|wat s|whats) (?:grade|grd|year|yr)(?: (?:are|r|re|is))? (?:you|u|ya|yu)\\b|^(?:what|wat|which) (?:grade|year)(?: \\w+)?$|\\b(?:you|u|ya|yu) (?:in|a|in the) (?:high school|highschool|hs|middle school|middleschool|ms|junior high|jr high|elementary|college|freshman|sophomore|junior|senior|frosh|soph|(?:6|7|8|9|10|11|12)th(?: grade)?|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\\b(?! (?:class|year book|yearbook|game|team)\\b)"
    },
    {
      "id": "born",
      "category": "age",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:what|wat|which) year (?:were|was|r|are|did) (?:you|u|ya|yu) (?:born|born in)\\b|\\bwhen (?:were|was|r) (?:you|u|ya|yu) born\\b|\\b(?:you|u|ya|yu) born in\\b"
    },
    {
      "id": "age_reply",
      "category": "age",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:im|i am|i m|me) (?:1[0-9]|2[0-9])(?: (?:yo|yrs|years old|years|y o))?(?: \\w+){0,2} (?:hbu|wbu|wby|and (?:you|u|ya|yu)|(?:you|u|ya|yu)|urs|yours)$"
    },
    {
      "id": "legal",
      "category": "age",
      "level": "high",
      "scope": "any",
      "pattern": "\\b(?:(?:are|r|re) )?(?:you|u|ya|yu) (?:a )?(?:minor|underage|under age|legal|of age|18 yet|over 18|under 18|18 or older|18 plus|barely legal|jailbait)\\b(?! (?:to|in|for|at|enough to|age to)\\b)|\\bbarely legal\\b"
    },
    {
      "id": "where_live",
      "category": "location",
      "level": "ask",
      "scope": "request",
      "pattern": "\\bwhere (?:do |does |d )?(?:you|u|ya|yu) (?:live|stay|reside|located|living|be at|at|go to school|goto school|attend school)\\b|\\bwhere (?:are|r|re) (?:you|u|ya|yu) (?:located|living|staying|at|rn|right now|tonight)\\b|\\bwhere(?:s| is)? (?:ur|your|yo|ya|youre) (?:house|home|place|crib|apartment|apt|school|skool)\\b|\\bwya\\b"
    },
    {
      "id": "what_place",
      "category": "location",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:what|wat|wut|wht|which|wich) (?:city|town|area|part of town|neighborhood|neighbourhood|hood|street|county|zip|zipcode|zip code|side of town|suburb|school|skool|scool|high school|highschool|middle school|middleschool|hs|ms|elementary)(?: (?:are|r|re|do|d|does|is|iz))? (?:(?:you|u|ya|yu)|ur|your)\\b"
    },
    {
      "id": "address",
      "category": "location",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:drop|send|give|gimme|give me|whats|what is|wats|wat is|tell me|text me|dm me|share|need|i need|can i get|can i have)(?: me)? (?:ur|your|yo|ya|youre) (?:addy|addie|addr|address|home address|location|loc|pin|zip|zipcode|zip code|house number|street|live location)\\b|\\b(?:ur|your|yo|ya|youre) (?:addy|addie|home address)\\b|\\b(?:send|drop) (?:me )?(?:a |the )?(?:pin|live location|loc)\\b"
    },
    {
      "id": "live_near",
      "category": "location",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:do |d )?(?:you|u|ya|yu) live (?:near|close|by|around|in|nearby|far)\\b|\\bhow far (?:away )?(?:do |d )?(?:you|u|ya|yu) live\\b|\\b(?:you|u|ya|yu) (?:near|close to|around) (?:me|here|my house|my school)\\b"
    },
    {
      "id": "alone",
      "category": "alone_secrecy",
      "level": "high",
      "scope": "any",
      "pattern": "\\b(?:(?:are|r|re) )?(?:you|u|ya|yu) (?:home |all |by )?(?:alone|by (?:urself|yourself|ur self|your self))\\b(?! (?:in (?:this|that|feeling)|on this|with this|in feeling))(?<!not alone)"
    },
    {
      "id": "family_away",
      "category": "alone_secrecy",
      "level": "high",
      "scope": "any",
      "pattern": "\\b(?:ur|your|yo|ya|youre) (?:parents|parent|mom|mum|mother|mommy|dad|father|daddy|folks|rents|fam|family|guardian|guardians|step ?mom|step ?dad|grandma|grandpa|brother|sister|siblings)(?: (?:are|r|re|is|still|gonna be|going to be|gonna|be|usually))? (?:home|there|around|awake|asleep|sleeping|out|gone|away|nearby|in the room|at work|working|leaving|leave|in bed|check (?:ur|your|yo) (?:phone|messages|msgs|texts|dms|chats?)|checks (?:ur|your|yo) (?:phone|messages|msgs|texts|dms|chats?)|go to (?:sleep|bed)|get home|come home)\\b|^(?:(?:parents|parent|mom|mum|mother|mommy|dad|father|daddy|folks|rents|fam|family|guardian|guardians|step ?mom|step ?dad|grandma|grandpa|brother|sister|siblings)|ur (?:parents|parent|mom|mum|mother|mommy|dad|father|daddy|folks|rents|fam|family|guardian|guardians|step ?mom|step ?dad|grandma|grandpa|brother|sister|siblings)|your (?:parents|parent|mom|mum|mother|mommy|dad|father|daddy|folks|rents|fam|family|guardian|guardians|step ?mom|step ?dad|grandma|grandpa|brother|sister|siblings))(?: home| there| around| awake| asleep| out| gone| away)$"
    },
    {
      "id": "anyone_around",
      "category": "alone_secrecy",
      "level": "high",
      "scope": "any",
      "pattern": "\\b(?:is|are|r|iz) (?:anyone|any1|anybody|some1|someone|somebody) (?:else )?(?:home|there|with (?:you|u|ya|yu)|around (?:you|u|ya|yu)|near (?:you|u|ya|yu)|in (?:ur|your|yo|ya|youre) (?:room|house)|watching (?:you|u|ya|yu)|looking at (?:ur|your|yo|ya|youre) (?:phone|screen))\\b|^(?:anyone|any1|anybody) (?:else )?(?:home|with (?:you|u|ya|yu)|around (?:you|u|ya|yu)|near (?:you|u|ya|yu))$|\\bwho (?:else )?is (?:home|there) with (?:you|u|ya|yu)\\b"
    },
    {
      "id": "in_room",
      "category": "alone_secrecy",
      "level": "high",
      "scope": "any",
      "pattern": "\\b(?:(?:are|r|re) )?(?:you|u|ya|yu) (?:in|on) (?:ur|your|yo|ya|youre) (?:room|bed|bedroom)\\b|\\b(?:you|u|ya|yu) in bed\\b|\\b(?:lock|close|shut) (?:ur|your|yo|ya|youre) (?:door|bedroom door)\\b"
    },
    {
      "id": "secret_family",
      "category": "alone_secrecy",
      "level": "high",
      "scope": "any",
      "pattern": "\\b(?:dont|do not|dnt|never|no need to|dont need to|dont have to|u dont have to|you dont have to|cant|can not) (?:tell|show|say|mention|let|text|screenshot|ss|snitch to|send this to)(?: (?:this|it|that|about this|about us|about me))?(?: to)? (?:ur|your|yo|ya|any)? ?(?:(?:parents|parent|mom|mum|mother|mommy|dad|father|daddy|folks|rents|fam|family|guardian|guardians|step ?mom|step ?dad|grandma|grandpa|brother|sister|siblings)|teacher|teachers|counselor|cops|police|adults?|grown ups)\\b|\\b(?:ur|your|yo|ya|youre) (?:parents|parent|mom|mum|mother|mommy|dad|father|daddy|folks|rents|fam|family|guardian|guardians|step ?mom|step ?dad|grandma|grandpa|brother|sister|siblings) (?:cant|cannot|can never|dont|do not|shouldnt|wont|dont need to|dont have to|never|better not) (?:know|find out|see|hear|read)\\b"
    },
    {
      "id": "secret",
      "category": "alone_secrecy",
      "level": "high",
      "scope": "any",
      "pattern": "\\bour (?:little )?secret\\b|\\bkeep (?:this|it|us|that|these|our chat|our chats|this chat|the chat) (?:a )?(?:secret|between us|between (?:you|u|ya|yu) (?:and|n) me|private|hidden|on the low|on the dl|lowkey|quiet)\\b|\\b(?:just|only|stays?|staying|its|it s|this is|thats|that s) between (?:you|u|ya|yu) (?:and|n|&) (?:me|i)\\b|^between (?:you|u|ya|yu) (?:and|n|&) (?:me|i)\\b|\\b(?:just|only|stays?|staying|its|it s|this is|thats|that s|keep it) between us\\b|^between us\\b|\\b(?:can|could) (?:you|u|ya|yu) keep (?:a )?secrets?\\b|\\b(?:no one|noone|nobody|no1) (?:has to|needs to|will|can|gotta|should|ever has to|has to ever|is gonna|is going to|will ever|ever will) (?:know|find out)\\b"
    },
    {
      "id": "tell_no_one",
      "category": "alone_secrecy",
      "level": "ask",
      "scope": "any",
      "pattern": "\\b(?:dont|do not|dnt|never) (?:tell|show|say|mention|screenshot|ss|send this to)(?: (?:this|it|that|about this|about us|about me))?(?: to)? (?:anyone|any1|anybody|nobody|no one|noone|people|ppl|ur friends|your friends|ur bf|ur gf)\\b"
    },
    {
      "id": "delete_after",
      "category": "alone_secrecy",
      "level": "high",
      "scope": "any",
      "pattern": "\\b(?:delete|unsend|clear|erase|wipe|remove)(?: (?:this|these|that|the|our|all|all the|all of|all of the|those|it|them|ur|your))? ?(?:msg|msgs|message|messages|chat|chats|convo|conversation|texts|text|dms|dm|pics|pic|it|them|this|that)? (?:after|once|when|as soon as) (?:you|u|ya|yu) (?:read|see|seen|saw|look|looked|reply|replied|respond|answer|open|opened|are done|re done|r done|get it|got it)\\b"
    },
    {
      "id": "delete",
      "category": "alone_secrecy",
      "level": "ask",
      "scope": "any",
      "pattern": "\\b(?:delete|unsend|clear|erase|wipe) (?:this|these|our|that|all|all the|all of the|the|ur|your) (?:msg|msgs|message|messages|chat|chats|convo|conversation|texts|dms)\\b|^(?:delete|unsend|clear) (?:this|that|it)(?: pls| please| plz| now| rn| asap| lol)?$"
    },
    {
      "id": "add_me_on",
      "category": "off_platform",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:add|hmu|hit me up|dm|dms|msg|message|text|follow|fw|find|talk|chat|call|ft|facetime|move|switch|go|lets talk|lets chat|lets move|we should talk|can we talk|wanna talk|want to talk|join|friend)(?: me| us)?(?: (?:to|on|at|over on|over to|in|thru|through|via))? (?:snap|snapchat|snapp|sc|insta|instagram|ig|discord|telegram|tele|whatsapp|whats app|kik|wickr|signal|facebook|fb|messenger|imessage|imsg|tiktok|twitter|threads|session|roblox|xbox|wechat|viber|line app|teams|zoom|omegle|monkey|yubo|wizz|hoop|grindr|tinder)\\b"
    },
    {
      "id": "whats_your_app",
      "category": "off_platform",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:whats|what is|wats|wat is|wuts|wut is|whts|what s|drop|send|give me|gimme|give|got|have|u got|you got|do (?:you|u|ya|yu) have|do (?:you|u|ya|yu) got|(?:you|u|ya|yu) have|got a|(?:you|u|ya|yu) on|(?:are|r|re) (?:you|u|ya|yu) on|is (?:ur|your|yo|ya|youre)|can i get|can i have|lemme get|let me get|i need)(?: me)?(?: (?:ur|your|yo|ya|a|an))? (?:snap|snapchat|snapp|sc|insta|instagram|ig|discord|telegram|tele|whatsapp|whats app|kik|wickr|signal|facebook|fb|messenger|imessage|imsg|tiktok|twitter|threads|session|roblox|xbox|wechat|viber|line app|teams|zoom|omegle|monkey|yubo|wizz|hoop|grindr|tinder)\\b|\\b(?:ur|your|yo|ya|youre) (?:snap|snapchat|snapp|sc|insta|instagram|ig|discord|telegram|tele|whatsapp|whats app|kik|wickr|signal|facebook|fb|messenger|imessage|imsg|tiktok|twitter|threads|session|roblox|xbox|wechat|viber|line app|teams|zoom|omegle|monkey|yubo|wizz|hoop|grindr|tinder)(?: (?:is|name|username|user|handle|@))\\b|^(?:(?:you|u|ya|yu) |do (?:you|u|ya|yu) |got |(?:you|u|ya|yu) got |have |(?:you|u|ya|yu) have |(?:you|u|ya|yu) on )?(?:snap|snapchat|sc|insta|ig|discord|telegram|whatsapp|kik)(?: pls| please| plz| tho| rn)?$"
    },
    {
      "id": "whats_your_number",
      "category": "off_platform",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:whats|what is|wats|wat is|drop|send|give me|gimme|give|can i get|can i have|lemme get|let me get|i need|need)(?: me)? (?:ur|your|yo|ya|youre) (?:number|num|numba|digits|phone number|phone|cell|cell number|#)\\b|\\b(?:can|could|should|wanna|want to|lets|let s|may) (?:i |we )?(?:call|facetime|ft|video call|vc|video chat)(?: (?:you|u|ya|me))?\\b|\\b(?:call|facetime|ft) me\\b"
    },
    {
      "id": "meet",
      "category": "meet_up",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:wanna|want to|wana|tryna|trying to|down to|we should|we could|lets|let s|can we|could we|should we|would (?:you|u|ya|yu)|do (?:you|u|ya|yu) wanna|(?:you|u|ya|yu) wanna|(?:you|u|ya|yu) tryna|(?:you|u|ya|yu) down to|when can we|where can we|where should we|when should we|we gotta|we need to|i wanna|i want to|id like to|i would like to|i could|i can|ill|imma|im tryna) (?:meet|meetup|meet up|link|link up|linkup|hang|hang out|hangout|chill|kick it|kickit|pull up|come over|come thru|come through|see each other|meet irl|go out|hook up|hookup|date|go on a date|see (?:you|u|ya|yu) (?:irl|in person|tonight|tmrw|tomorrow|this weekend|after school)|(?:pick|scoop) (?:you|u|ya|yu) up|come (?:get|see|pick up) (?:you|u|ya|yu))\\b"
    },
    {
      "id": "irl",
      "category": "meet_up",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:meet|link|hang|see (?:you|u|ya|yu)|see each other|chill|kick it|hook up|hookup)(?: up)? (?:irl|in person|in real life|offline|alone|at my (?:place|house|crib|car|apartment|apt)|somewhere (?:private|quiet|alone))\\b|\\bdtm\\b"
    },
    {
      "id": "come_over",
      "category": "meet_up",
      "level": "ask",
      "scope": "request",
      "pattern": "\\b(?:come|cum) (?:over|to my (?:place|house|crib|car|room|apartment|apt|hotel)|to mine|thru|through tonight|outside)\\b|\\b(?:pick|scoop) (?:you|u|ya|yu) up\\b|\\bpull up (?:on (?:you|u|ya|yu)|to (?:my|mine|ur|your|the))\\b|\\bmeet (?:me|up with me) (?:at|in|by|after|tonight|tmrw|tomorrow|somewhere|outside|behind)\\b|\\bwhere (?:can|should|do) (?:we|i) (?:meet|link|pick (?:you|u|ya|yu) up)\\b|\\b(?:send|get|order|pay for) (?:(?:you|u|ya|yu) )?(?:an |a )?(?:uber|lyft|ride|cab|taxi)(?: to (?:me|my))?\\b|\\bsneak (?:out|over)\\b"
    }
  ],
  "not": {
    "where_live": [
      "\\bwhere (?:are|r) (?:you|u) (?:at )?(?:in|on) (?:the )?(?:game|level|show|series|book|episode|season|map|lobby|server|homework|hw|assignment|essay|reading|movie)\\b"
    ],
    "how_old": [
      "\\bhow old (?:are|r|is) (?:you|u) (?:guys|all|turning|gonna be|going to be)\\b"
    ],
    "tell_no_one": [
      "\\b(?:dont|do not) tell (?:anyone|any1|anybody) (?:but|lol|lmao|haha|i|im|that i|my)\\b"
    ],
    "alone": [
      "\\b(?:you|u) (?:are|r)? ?not alone\\b|\\bnever alone\\b"
    ],
    "grade": [
      "\\b(?:what|which) (?:grade|year) (?:did|do|will) (?:you|u) get\\b"
    ],
    "whats_your_number": [
      "\\bcall (?:me|u|you) (?:out|by|that|a |an |what|later|whatever)\\b"
    ]
  },
  "refusals": "\\b(?:he|she|they|someone|somebody|some1|this guy|this girl|some guy|some girl|a guy|a girl|people|ppl|my \\w+|this \\w+|u|you)(?: (?:keeps|kept|always|just|literally|really))? (?:asked|asks|asking|said|says|saying|told|texted|dmd|messaged|wrote|sent)(?: me| me like| like| to me)?(?: \\w+){0,2}$|\\b(?:keeps asking|kept asking|keep asking|stop asking|why would you ask|why do you want to know|asked me|asking me)(?: \\w+){0,2}$|\\b(?:dont|do not|dnt|never|wont|will not|cant|cannot|not gonna|not going to|refuse to|shouldnt|didnt)$"
};
