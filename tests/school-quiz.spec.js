import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const release=JSON.parse(readFileSync('tests/fixtures/weekly-game/release.json'));
const school={id:1,name:'East High'};
test.use({serviceWorkers:'block',viewport:{width:390,height:844}});

// Install clocks and API observers only after the protected play page has loaded.
async function visitGuest(page) {
    const response = await page.goto('/quiz/', {waitUntil: 'commit'});
    await page.waitForURL('**/app/quiz/', {waitUntil: 'load'});
    return response;
}

test('guest starts without sign-in, answers once, sees scores and enters Valid after play',async({page})=>{
    const requests=[];
    await page.route('**/api/v1/school-quiz/guest',route=>{
        const req=route.request();
        expect(req.headers()['x-quiz-guest']).toMatch(/^[a-f0-9]{64}$/);
        const body=req.postDataJSON();
        if(body.op==='rating')return route.fulfill({json:{rating:1200}});
        requests.push(body);
        const round={player:{name:'Hidden',profile_picture_url:'/private.png'},opponent:{name:'Secret',gender:'female',grade:10},rival:{name:'Pine Crest High'},match:'ticket',index:0,mode:'bot',score:0,rival_score:0,remaining:10000,selected:null,
            question:{category:'Math',prompt:'What’s 15% of 80?',options:['8','10','12','16'],flags:[]}};
        if(body.op==='join')return route.fulfill({json:{...round,phase:'question'}});
        if(body.op==='answer')return route.fulfill({json:{...round,phase:'reveal',remaining:700,score:116,points:116,key:2,answer:'12',selected:2}});
        return route.fulfill({json:{...round,phase:'result',score:500,rival_score:320,correct:5,change:0,rating:1200}});
    });
    await page.route('**/highschools/search?*',route=>route.fulfill({json:{schools:[school]}}));
    const open=await visitGuest(page);
    expect(open.status()).toBe(200);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.locator('.sq-scores')).toContainText('Rival');
    await expect(page.locator('.sq-scores')).not.toContainText(/Secret|Hidden|bot|Simulated match|CPU|Girl|10th/i);
    await expect(page.locator('.sq-avatar img')).toHaveCount(0);
    const buttons=page.locator('.sq-grid button');
    await expect(buttons).toHaveCount(4);
    const grid=await buttons.evaluateAll(bs=>bs.map(b=>b.getBoundingClientRect().y));
    expect(grid[0]).toBe(grid[1]);
    expect(grid[2]).toBeGreaterThan(grid[0]);
    await expect(page.locator('.sq-time')).toHaveText('0:09');
    await buttons.nth(2).click();
    await expect(page.getByText(/\+116 pts/)).toBeVisible();
    await expect(page.getByText('You won')).toBeVisible();
    expect(requests[1]).toEqual({op:'answer',match:'ticket',index:0,choice:2});
    await page.getByText('Rep my school').click();
    await page.getByRole('searchbox').fill('East');
    await page.getByRole('button',{name:/East High/}).click();
    await expect(page.getByText('Join Valid to play for your school.')).toBeVisible();
    expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('valid:quiz-school')))).toEqual({id:1,name:'East High'});
    await expect(page.getByRole('link',{name:'Join Valid'})).toHaveAttribute('href',/\/app\/\?.*quiz=rankings/);
});

test('Inbox keeps the weekly game and opens the signed-in quiz and school board',async({page})=>{
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async release=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        DemoAPI.prototype.getWeeklyGame=async()=>({release,discovery_required:false,
            school_quiz:{position:2,badge:'NEW',icon:'brain',featured:true}});
        DemoAPI.prototype.getWeeklyGameLeaderboard=async()=>({entries:[]});
        DemoAPI.prototype.request=async path=>{
            if(!path.startsWith('/school-quiz/rankings'))throw Error(path);
            return {school:{name:'East High'},rating:1240,entries:[{name:'Sam',rank:1,rating:1280,games:1,me:true}]};
        };
    },release);
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const tiles=page.locator('#weeklyGameRoot .weekly-game-tile');
    await expect(tiles.first()).toContainText('67 Challenge');
    await expect(tiles.nth(1)).toContainText('Smartest School');
    await tiles.nth(1).click();
    await page.getByRole('button',{name:'Rankings'}).click();
    await expect(page.getByText('My school',{exact:true})).toBeVisible();
    await expect(page.locator('.sq-row').first()).toContainText('1280');
    await expect(page.locator('.sq-row small')).toHaveCount(0);
    await expect(page.getByText('Rep my school')).toHaveCount(0);
});

test('a missing weekly release does not hide Smartest School',async({page})=>{
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        DemoAPI.prototype.getWeeklyGame=async()=>({release:null,school_quiz:{position:1}});
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    await expect(page.locator('#weeklyGameRoot [data-open-quiz]')).toContainText('Smartest School');
});

test('signed-in handoff after login opens the board for the account school',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        DemoAPI.prototype.request=async path=>{
            if(!path.startsWith('/school-quiz/rankings'))throw Error(path);
            return {school:{name:'Verified High'},rating:1200,entries:[],locked:true};
        };
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    await expect(page.locator('dialog.sq')).toContainText('Verified High');
    await expect(page.locator('dialog.sq')).toContainText('Unlock Classmates');
    await expect(page).not.toHaveURL(/quiz=rankings/);
});

for (const colorScheme of ['light','dark']) {
    test('mobile quiz render '+colorScheme, async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:{
            phase:'question',match:'demo',index:2,remaining:10000,mode:'bot',score:114,rival_score:111,
            opponent:{gender:'male',grade:8},rival:{name:'Oak Hill Middle'},
            question:{category:'Science',prompt:'Which planet has the most prominent rings?',flags:[],options:['Venus','Earth','Saturn','Mars']}
        }}));
        await visitGuest(page);
        await page.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await expect(page.getByText('Saturn')).toBeInViewport();
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('question-'+colorScheme+'.png')});
    });
}

for (const colorScheme of ['light','dark']) {
    test('four games stay reachable and the quiz opens from Inbox '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.goto('/app/?demo=1&signin=1');
        await page.evaluate(async release=>{
            const {DemoAPI}=await import('/app/demo-api.js');
            DemoAPI.prototype.getWeeklyGame=async()=>({release,discovery_required:false,
                games:[release,{...release,title:'Skyline'},{...release,title:'Hoops'}].map(release=>({release})),
                school_quiz:{position:1,badge:'NEW',icon:'brain',featured:true}});
            DemoAPI.prototype.getWeeklyGameLeaderboard=async()=>({entries:[]});
            DemoAPI.prototype.request=async (path,{body})=>{
                if(path!=='/school-quiz/play'||JSON.parse(body).op!=='join')throw Error(path);
                return {phase:'question',match:'demo',index:0,remaining:10000,mode:'bot',score:0,rival_score:0,
                    school:{name:'East High'},rival:{name:'West High'},
                    player:{gender:'male',grade:11},opponent:{gender:'female',grade:10},
                    question:{category:'Math',prompt:'What’s 15% of 80?',flags:[],options:['8','10','12','16']}};
            };
        },release);
        await page.getByRole('button',{name:/^sign in$/i}).click();
        const root=page.locator('#weeklyGameRoot');
        const tiles=root.locator('.weekly-game-tile');
        await expect(tiles).toHaveCount(4);
        await expect(tiles.first()).toContainText('Smartest School');
        await expect(tiles.first()).toBeInViewport({ratio:0.95});
        await page.evaluate(()=>document.fonts.ready);
        await expect(tiles.first().locator('.quiz-featured')).toBeVisible();
        expect(await tiles.first().locator('.weekly-game-tile-name').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
        await root.screenshot({path:info.outputPath('games-'+colorScheme+'.png')});
        await root.getByRole('button',{name:'More games'}).click();
        await expect(root.getByRole('button',{name:'Back to first game'})).toBeVisible();
        await expect(tiles.last()).toBeInViewport({ratio:0.9});
        await root.getByRole('button',{name:'Back to first game'}).click();
        await expect(tiles.first()).toBeInViewport({ratio:0.95});
        await tiles.first().click();
        await page.locator('.sq-main').click();
        await expect(page.locator('dialog.sq')).toContainText('West High');
        await expect(page.locator('.sq-scores')).toContainText('Rival');
        await expect(page.locator('.sq-grid button')).toHaveCount(4);
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('member-'+colorScheme+'.png')});
        await page.locator('dialog.sq [aria-label="Close"]').click();
        await expect(root).toBeVisible();
    });
}

test('server milliseconds decide equal points and explain the result',async({page})=>{
    await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:{
        phase:'result',mode:'human',score:560,rival_score:560,correct:5,
        result:'win',tiebreak_ms:37,change:16,rating:1216
    }}));
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1',exact:true}).click();
    await expect(page.getByText('You won')).toBeVisible();
    await expect(page.getByText('Faster by 37 ms on correct answers')).toBeVisible();
});

for (const colorScheme of ['light','dark']) {
    test('signed-in cards and continuous standings '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.goto('/app/?demo=1&signin=1&quiz=rankings');
        await page.evaluate(async()=>{
            const {DemoAPI}=await import('/app/demo-api.js');
            const home={name:'East High',logo:'/quiz/bolt.svg'};
            const player={name:'Sam',gender:'male',grade:9,profile_picture_url:'/quiz/brain.svg'};
            const opponent={name:'Jordan',gender:'non-binary',grade:12,profile_picture_url:'/quiz/trophy.svg'};
            DemoAPI.prototype.request=async(path)=>{
                if(path==='/school-quiz/play')return {
                    phase:'result',mode:'human',score:455,rival_score:435,correct:4,rating:1220,change:15,
                    starting_rating:1205,school_counted:true,school_rank:{before:3,after:2},
                    player,opponent,school:home,rival:{name:'West High',logo:'/quiz/trophy.svg'}
                };
                if(!path.endsWith('average=true&window=all&weekly=true'))throw Error(path);
                const local=path.includes('scope=school');
                return {school:home,rating:1220,minimum_players:local?undefined:1,entries:[
                    {...(local?{...opponent,games:60,user_id:'id-a',accuracy:79}:{name:'West High'}),rank:1,rating:1290},
                    {...(local?player:home),rank:2,rating:1220,me:true},
                ]};
            };
        });
        await page.getByRole('button',{name:/^sign in$/i}).click();
        const quiz=page.locator('dialog.sq');
        await expect(quiz.locator('button.sq-row .sq-avatar img')).toHaveCount(1);
        await expect(quiz.locator('.sq-row.me .sq-avatar img')).toHaveCount(1);
        await expect(quiz.locator('button.sq-row')).toContainText('Jordan');
        await page.evaluate(()=>document.fonts.ready);
        await quiz.screenshot({path:info.outputPath('board-'+colorScheme+'.png')});
        for (const scope of ['Within 50 mi','State']) {
            await quiz.getByText(scope,{exact:true}).click();
            await expect(quiz.locator('.sq-row .sq-mark')).toHaveCount(2);
            await expect(quiz.getByText('Average Elo',{exact:true})).toBeVisible();
            await expect(quiz.locator('.sq-list')).not.toContainText(/games|undefined|% correct/);
            await quiz.screenshot({path:info.outputPath('average-'+scope+'-'+colorScheme+'.png')});
            await expect(quiz.locator('.sq-row .sq-avatar, button.sq-row')).toHaveCount(0);
            await expect(quiz.locator('.sq-tabs')).toHaveCount(1);
        }
        await quiz.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await expect(quiz.locator('.sq-scores .sq-avatar')).toHaveCount(0);
        const logos=quiz.locator('.sq-scores .sq-mark img');
        await expect(logos).toHaveCount(2);
        await logos.evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
        await expect(logos.first()).toHaveAttribute('src','/quiz/bolt.svg');
        await expectResultActions(quiz,true);
        await expect(quiz.locator('.sq-move strong')).toHaveText('#3 → #2');
        await expect(quiz.locator('.sq-move text')).toHaveText('EH');
        await expect(quiz.locator('.sq-scores')).toContainText('Non-binary · 12th');
        await expect(quiz.locator('.sq-scores')).toContainText('You');
        await expect(quiz.locator('.sq-scores')).not.toContainText(/Sam|Jordan|Simulated/);
        await quiz.screenshot({path:info.outputPath('duel-'+colorScheme+'.png')});
        await page.setViewportSize({width:320,height:568});
        await expectResultActions(quiz,true);
        await quiz.screenshot({path:info.outputPath('compact-result-'+colorScheme+'.png')});
        await quiz.locator('.sq-move').click();
        await expect(quiz.locator('[aria-pressed=true]')).toHaveText('Within 50 mi');
        await quiz.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await quiz.locator('.sq-change').click();
        await expect(quiz.locator('.sq-tabs')).toBeVisible();
    });
}

test('a ranked classmate outside the loaded directory opens their profile',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        const original=DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile=async function(id) {
            if(id==='quiz-peer')return {user_id:id,first_name:'Jordan',username:'quizpeer'};
            return original.call(this,id);
        };
        DemoAPI.prototype.request=async path=>{
            if(!path.startsWith('/school-quiz/rankings'))throw Error(path);
            return {school:{name:'East High'},rating:1220,entries:[
                {name:'Jordan',user_id:'quiz-peer',rating:1280,games:5,rank:1},
            ]};
        };
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    await page.locator('button.sq-row').click();
    await expect(page.locator('#classmateProfileDialog')).toBeVisible();
    await expect(page.locator('#classmateProfileCard')).toContainText('@quizpeer');
});

for (const colorScheme of ['light','dark']) {
    test('same-school duel shows approved photos and clears them if access changes '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.goto('/app/?demo=1&signin=1&quiz=rankings');
        await page.evaluate(async()=>{
            const {DemoAPI}=await import('/app/demo-api.js');
            const school={id:7,name:'East High'};
            DemoAPI.prototype.request=async(path,options)=>{
                if(path.startsWith('/school-quiz/rankings'))return {school,rating:1200,entries:[]};
                const match={match:'classmates',mode:'human',school,rival:school,score:0,rival_score:0,starting_rating:1200};
                const op=JSON.parse(options.body).op;
                const round={...match,phase:'question',index:0,remaining:10000,
                    question:{category:'Math',prompt:'What’s 15% of 80?',flags:[],options:['8','10','12','16']}};
                if(op==='join')return {...round,rival_rating:1200,
                    player:{name:'Sam',profile_picture_url:'/quiz/brain.svg'},
                    opponent:{name:'Jordan',profile_picture_url:'/quiz/trophy.svg'}};
                if(op==='answer')return {...round,selected:2,remaining:8100,locked_remaining:8200};
                return {...match,phase:'result',score:120,correct:1,rating:1216,change:16};
            };
        });
        await page.getByRole('button',{name:/^sign in$/i}).click();
        const quiz=page.locator('dialog.sq');
        await quiz.getByRole('button',{name:'Play 1v1',exact:true}).click();
        const scores=quiz.locator('.sq-scores');
        await expect(scores.locator('.sq-avatar img')).toHaveCount(2);
        await expect(scores).toContainText('Jordan');
        await expect(scores.locator('.sq-elo')).toHaveText(['1200 Elo','1200 Elo']);
        await expect(scores).toContainText('Sam');
        await expect(scores).not.toContainText('East High');
        await page.evaluate(()=>document.fonts.ready);
        await quiz.screenshot({path:info.outputPath('classmates-'+colorScheme+'.png')});
        await quiz.getByText('12',{exact:true}).click();
        await expect(quiz.getByRole('status')).toHaveText('Answer locked');
        await expect(scores.locator('.sq-avatar img')).toHaveCount(0);
        await expect(scores).not.toContainText(/Jordan|Sam/);
        await expect(scores.locator('.sq-elo')).toHaveText(['1200 Elo']);
        await expect(quiz.locator('.sq-change strong')).toHaveText('+16 Elo');
        await expect(quiz.locator('.sq-change small')).toHaveText('1200 → 1216');
        await expect(scores.locator('.sq-elo')).toHaveCount(0);
        await expectResultActions(quiz, true);
        await expect(quiz.getByText('Rep my school')).toHaveCount(0);
        await quiz.screenshot({path:info.outputPath('member-result-'+colorScheme+'.png')});
        await expect(scores.locator('.sq-avatar img')).toHaveCount(0);
        await expect(scores).not.toContainText(/Jordan|Sam/);
    });
}

for (const colorScheme of ['light','dark']) {
    test('one second matchup, private lock and both picks '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.clock.install({time:new Date('2026-12-21T20:00:00Z')});
        await visitGuest(page);
        await page.clock.pauseAt(new Date('2026-12-21T20:00:30Z'));
        const calls=[];
        await page.route('**/api/v1/school-quiz/guest',route=>{
            const {op,choice}=route.request().postDataJSON();
            calls.push(op);
            const base={match:'demo',mode:'human',score:0,rival_score:0,starting_rating:1200,rival_rating:1385};
            const question={category:'Math',prompt:'What’s 15% of 80?',options:['8','10','12','16'],flags:[]};
            if(op==='join')return route.fulfill({json:{...base,phase:'matched',matchup:true,remaining:1000}});
            if(op==='status')return route.fulfill({json:{index:0,rival_locked:true}});
            if(op==='answer')return route.fulfill({json:{...base,phase:'reveal',index:0,remaining:1800,
                question,key:2,answer:'12',selected:choice,points:115,score:115,
                rival_score:colorScheme==='dark'?111:0,rival_points:colorScheme==='dark'?111:0,rival_selected:colorScheme==='dark'?2:0}});
            return route.fulfill({json:{...base,phase:'question',question,index:0,remaining:10000,rival_locked:false}});
        });
        await page.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await expect(page.locator('.sq-matchup')).toContainText('VS');
        await expect(page.locator('.sq-elo')).toHaveCount(0);
        await expect(page.locator('.sq-grid, .sq-time')).toHaveCount(0);
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('intro-'+colorScheme+'.png')});
        await page.clock.runFor(990);
        expect(calls).toEqual(['join']);
        await page.clock.runFor(40);
        await expect(page.locator('.sq-time')).toHaveText('0:10');
        await page.clock.runFor(1600);
        await expect(page.getByLabel('Rival answered')).toBeVisible();
        await expect(page.locator('.sq-elo')).toHaveCount(0);
        await expect(page.locator('.sq-pick, .right, .sq-award')).toHaveCount(0);
        await expect(page.locator('.sq-grid button:enabled')).toHaveCount(4);
        await page.clock.runFor(2000);
        expect(calls).toEqual(['join','sync','status']);
        await page.locator('.sq-grid button').nth(2).click();
        const picks=page.locator('.sq-pick');
        await expect(picks).toHaveCount(2);
        await expect(page.locator('.sq-award')).toHaveText(['+115 pts',colorScheme==='dark'?'+111 pts':'+0 pts']);
        await expect(page.getByRole('status')).toHaveText('100 base + 15 speed');
        await expect(page.locator('.right .sq-pick')).toHaveText(colorScheme==='dark'?['You','Rival']:['You']);
        if(colorScheme==='light')await expect(page.locator('.sq-grid button').first().locator('.sq-pick')).toHaveText('Rival');
        else {
            const [you,rival]=await picks.evaluateAll(items=>items.map(item=>item.getBoundingClientRect()));
            expect(you.right).toBeLessThan(rival.left);
            expect(you.top).toBe(rival.top);
        }
        await expect(page.locator('.sq-elo, .sq-change')).toHaveCount(0);
        await page.screenshot({path:info.outputPath('reveal-'+colorScheme+'.png')});
    });
}

for (const colorScheme of ['light','dark']) {
    test('home explains representing your school '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        let reads=0;
        await page.route('**/api/v1/school-quiz/guest',route=>{
            reads++;
            return route.fulfill({json:{rating:1216}});
        });
        await visitGuest(page);
        await expect(page.locator('h1')).toHaveText('Which school is the smartest?');
        await expect(page.locator('.sq-main')).toBeInViewport();
        expect(await page.evaluate(()=>localStorage.getItem('valid:quiz-guest'))).toBeNull();
        await page.evaluate(()=>localStorage.setItem('valid:quiz-guest','d'.repeat(64)));
        await page.reload();
        await expect(page.locator('h1')).toHaveText('Which school is the smartest?');
        // New or back again, a guest plays for no school and no rating, so nothing is asked.
        await expect(page.locator('main')).not.toContainText(/Represent|Rating|Elo/);
        expect(reads).toBe(0);
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('guest-home-'+colorScheme+'.png')});
        await page.goto('/app/?demo=1&signin=1');
        await page.evaluate(async release=>{
            const {DemoAPI}=await import('/app/demo-api.js');
            DemoAPI.prototype.request=async(path,options)=>{
                if(path==='/school-quiz/play'&&JSON.parse(options.body).op==='rating')return {rating:1342};
                throw Error(path);
            };
            DemoAPI.prototype.getWeeklyGame=async()=>({release,discovery_required:false,
                school_quiz:{position:1,badge:'NEW',icon:'brain',featured:true}});
            DemoAPI.prototype.getWeeklyGameLeaderboard=async()=>({entries:[]});
        },release);
        await page.getByRole('button',{name:/^sign in$/i}).click();
        await page.locator('#weeklyGameRoot .weekly-game-tile').first().click();
        const quiz=page.locator('dialog.sq');
        await expect(quiz.locator('.sq-pitch')).toHaveText('Represent your school in Trivia!');
        await expect(quiz.locator('.sq-main')).toBeInViewport();
        await page.evaluate(()=>document.fonts.ready);
        await expect(quiz.locator('.sq-current')).toHaveText('Your Elo 1342');
        await quiz.screenshot({path:info.outputPath('home-'+colorScheme+'.png')});
    });
}

for(const method of ['native','clipboard','cancel','manual','copy']){
    test('result challenge '+method,async({page},info)=>{
        const code='f301ddc1-f58c-4869-937b-42db879f3321';
        const requests=[];
        await page.addInitScript(method=>{
            window.sent=[];
            const share=async payload=>{
                window.sent.push(payload);
                if(method==='cancel')throw new DOMException('Closed','AbortError');
            };
            Object.defineProperty(navigator,'share',{value:['native','cancel','copy'].includes(method)?share:undefined});
            Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
                if(method==='manual')throw new DOMException('Denied','NotAllowedError');
                window.sent.push(text);
            }}});
        },method);
        await page.route('**/api/v1/school-quiz/guest',async route=>{
            const body=route.request().postDataJSON();
            if(body.op==='rating')return route.fulfill({json:{rating:1200}});
            requests.push(body);
            if(body.op==='share')return route.fulfill({json:{challenge:code}});
            return route.fulfill({json:{phase:'result',match:'finished',mode:'human',score:542,
                rival_score:418,correct:5,result:'win',change:16,rating:1216}});
        });
        await page.emulateMedia({colorScheme:method==='native'?'dark':'light'});
        await visitGuest(page);
        const url=new URL('/quiz/?c='+code,page.url()).href;
        await page.getByRole('button',{name:'Play 1v1'}).click();
        const invite=page.getByRole('button',{name:'Challenge a friend'});
        await expect(invite).toBeVisible();
        await expect(page.getByRole('heading',{name:/You won|Draw|You lost/})).toBeVisible();
        await expect(page.locator('.sq-main')).toHaveText('Rep my school');
        await expect(page.getByRole('button',{name:'Copy link'})).toBeVisible();
        await expect(page.getByRole('searchbox')).toHaveCount(0);
        await expect(page.getByRole('button',{name:'Play again'})).toBeInViewport();
        expect(requests).toEqual([{op:'join'}]);
        expect(await page.evaluate(()=>window.sent)).toEqual([]);
        if(method==='native'||method==='clipboard'){
            await page.evaluate(()=>document.fonts.ready);
            await page.screenshot({path:info.outputPath('result-'+method+'.png')});
        }
        const action=method==='copy'?page.getByRole('button',{name:'Copy link'}):invite;
        await action.click();
        await expect(action).toBeEnabled();
        await expect(invite).toBeEnabled();
        expect(requests[1]).toEqual({op:'share',match:'finished'});
        if(method==='manual'){
            await expect(page.getByRole('textbox',{name:'Challenge link'})).toHaveValue(url);
        }else if(method==='clipboard'||method==='copy'){
            await expect(page.getByRole('status')).toHaveText('Link copied!');
            expect(await page.evaluate(()=>window.sent)).toEqual([url]);
        }else{
            expect(await page.evaluate(()=>window.sent)).toEqual([{text:'Can you beat me in Smartest School?',url}]);
            await expect(page.getByRole('status')).toBeEmpty();
        }
        await page.goto(url);
        await expect(page.getByRole('heading',{name:'Can you beat me?'})).toBeVisible();
        await page.getByRole('button',{name:'Play',exact:true}).click();
        await expect(invite).toBeVisible();
        expect(requests[2]).toEqual({op:'join',challenge:code});
    });
}

test('leaving a quiz cancels late clipboard fallback',async({page})=>{
    await visitGuest(page);
    await page.evaluate(async()=>{
        const {mount}=await import('/quiz/game.js');
        const root=document.createElement('dialog');
        document.body.append(root);
        root.showModal();
        window.writes=0;
        Object.defineProperty(navigator,'share',{value:()=>new Promise((_,reject)=>{
            window.rejectShare=()=>reject(new DOMException('Denied','NotAllowedError'));
        })});
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>window.writes++}});
        window.unmount=mount(root,{member:true,request:async(_,opts)=>JSON.parse(opts.body).op==='share'
            ?{challenge:'f301ddc1-f58c-4869-937b-42db879f3321'}
            :{phase:'result',match:'done',mode:'human',score:542,rival_score:418,correct:5,rating:1216,change:16}});
    });
    await page.locator('dialog [data-action=join]').click();
    await page.locator('dialog [data-action=share]').click();
    await page.waitForFunction(()=>!!window.rejectShare);
    await page.evaluate(()=>{
        window.unmount();
        document.querySelector('dialog').remove();
        window.rejectShare();
    });
    expect(await page.evaluate(()=>window.writes)).toBe(0);
});

for (const mode of ['bot','human','friend']) {
    test('countdown stays live after lock against '+mode,async({page},info)=>{
        await page.emulateMedia({colorScheme:mode==='bot'?'dark':'light'});
        await page.clock.install({time:new Date('2026-12-21T20:00:00Z')});
        await visitGuest(page);
        await page.clock.pauseAt(new Date('2026-12-21T20:00:30Z'));
        const responses=[];
        const base={phase:'question',match:'duel',mode,index:0,score:0,rival_score:0,
            question:{category:'Math',prompt:'What’s 15% of 80?',options:['8','10','12','16'],flags:[]}};
        const locked={...base,selected:2,locked_remaining:9000};
        await page.route('**/api/v1/school-quiz/guest',route=>{
            const op=route.request().postDataJSON().op;
            if(op==='join')return route.fulfill({json:{...base,remaining:10000}});
            responses.push({op,reply:json=>route.fulfill({json})});
        });
        const reply=async(op,data)=>{
            await expect.poll(()=>responses.length).toBe(1);
            const next=responses.shift();
            expect(next.op).toBe(op);
            await next.reply(data);
        };
        await page.getByRole('button',{name:'Play 1v1'}).click();
        const time=page.locator('.sq-time'),pick=page.locator('[data-pick="2"]');
        await expect(time).toHaveText('0:10');
        await page.evaluate(()=>{window.grid=document.querySelector('.sq-grid');window.cards=document.querySelector('.sq-scores');});
        await page.clock.runFor(1000);
        await pick.click();
        await expect(pick).toHaveClass('picked');
        await expect(page.locator('[data-pick]:disabled')).toHaveCount(4);
        if(mode==='human'){
            await page.clock.runFor(1100);
            expect(await time.textContent()).toBe('0:08');
        }
        await reply('answer',{...locked,remaining:9000,...(mode==='human'?{}:{sync_in:3500})});
        await expect(page.getByRole('status')).toHaveText('Answer locked');
        await page.clock.runFor(1200);
        expect(await time.textContent()).toBe(mode==='human'?'0:07':'0:08');
        expect(await page.locator('progress').evaluate(p=>p.value)).toBeLessThan(8000);
        expect(await page.evaluate(()=>window.grid.isConnected&&window.cards.isConnected)).toBe(true);
        await expect(page.locator('.sq-pick,.right')).toHaveCount(0);
        await page.screenshot({path:info.outputPath('waiting-'+mode+'.png')});
        if(mode==='human'){
            await reply('sync',{...locked,remaining:7200});
            await expect.poll(()=>page.evaluate(()=>window.grid.isConnected)).toBe(true);
            await page.clock.runFor(1300);
        }else await page.clock.runFor(2400);
        await reply('sync',{...locked,phase:'reveal',remaining:1800,score:118,points:118,key:2,answer:'12',rival_selected:1});
        await expect(pick).toHaveClass('right');
        await expect(page.getByRole('status')).toContainText('100 base + 18 speed');
        await expect(time).toHaveText('0:00');
        await page.clock.runFor(1900);
        await reply('sync',{...base,index:1,remaining:10000});
        await expect(time).toHaveText('0:10');
        await expect(pick).toBeEnabled();
    });
}


for(const [outcome,change,label] of [['win',24,'+24 Elo'],['loss',-8,'−8 Elo'],['draw',0,'0 Elo']]){
    test('Elo result '+outcome+', for a member and never for a guest',async({page},info)=>{
        await page.emulateMedia({colorScheme:outcome==='win'?'dark':'light'});
        const result={phase:'result',mode:'human',score:450,rival_score:{win:448,loss:471,draw:450}[outcome],
            correct:4,result:outcome,change,starting_rating:1200,rating:1200+change};
        const quiz=await openMember(page,{rating:{rating:1200},join:result});
        await quiz.getByRole('button',{name:'Play 1v1'}).click();
        await expect(quiz.locator('.sq-change strong')).toHaveText(label);
        await expect(quiz.locator('.sq-change small')).toHaveText('1200 → '+(1200+change));
        await expect(quiz.locator('.sq-scores .sq-elo')).toHaveCount(0);
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('elo-'+outcome+'.png')});
        await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:result}));
        await visitGuest(page);
        await page.getByRole('button',{name:'Play 1v1'}).click();
        await expect(page.locator('.sq-main')).toHaveText('Rep my school');
        await expect(page.locator('main')).not.toContainText(/Elo|Rating|Unranked|for your school/);
    });
}


test('home rating cannot delay play or replace a matchup',async({page})=>{
    const quiz=await openMember(page,{rating:'wait',ratingLater:{rating:1200},join:{phase:'matched',match:'live',mode:'human',matchup:true,
        starting_rating:1248,rival_rating:1278,remaining:10000,score:0,rival_score:0}});
    await expect.poll(()=>page.evaluate(()=>!!window.release)).toBe(true);
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('.sq-elo')).toHaveText(['1248 Elo','1278 Elo']);
    await page.evaluate(()=>window.release());
    await expect(quiz.locator('.sq-current')).toHaveCount(0);
    await expect(quiz.locator('.sq-elo')).toHaveText(['1248 Elo','1278 Elo']);
});

test('geography adds a flag to each named choice without replacing its label',async({page})=>{
    const names=['Canada','Japan','South Korea','United Kingdom'];
    await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:{
        phase:'question',match:'test',index:0,remaining:10000,mode:'human',score:0,rival_score:0,
        question:{category:'Capitals',prompt:'Which country has Tokyo as its capital?',options:names,
            flags:[],option_flags:['ca','jp','kr','gb']}
    }}));
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1',exact:true}).click();
    const buttons=page.locator('.sq-grid button');
    await expect(buttons).toHaveText(names);
    await expect(buttons.locator('img')).toHaveCount(4);
    await expect(page.getByRole('button',{name:'Japan',exact:true}).locator('img')).toHaveAttribute('src',/flags\/jp.png$/);
    await expect(buttons.last()).toBeInViewport();
});

for(const enabled of [true,false]){
    test('the Games switch replaces only Hand Ninja, enabled='+enabled,async({page})=>{
        await page.goto('/app/?demo=1&signin=1');
        await page.evaluate(async({release,enabled})=>{
            const {DemoAPI}=await import('/app/demo-api.js');
            DemoAPI.prototype.getWeeklyGame=async()=>({release,discovery_required:false,
                games:[release,{...release,game_id:'hand-ninja',title:'Hand Ninja'},{...release,title:'Hoops'}].map(release=>({release})),
                school_quiz:enabled?{position:1,badge:'NEW',icon:'brain',featured:true}:null});
            DemoAPI.prototype.getWeeklyGameLeaderboard=async()=>({entries:[]});
        },{release,enabled});
        await page.getByRole('button',{name:/^sign in$/i}).click();
        const tiles=page.locator('#weeklyGameRoot .weekly-game-tile-name');
        await expect(page.getByRole('button',{name:'More games'})).toHaveCount(0);
        await expect(tiles).toHaveText(enabled?['Smartest School',release.title,'Hoops']:[release.title,'Hand Ninja','Hoops']);
    });
}

test('share a personal or school Story without identities, counts or automatic posting',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        DemoAPI.prototype.request=async path=>({school:{name:'East High'},rating:1234,
            entries:[{name:path.includes('scope=school')?'Private Name':'East High',rank:12,rating:1234,games:99,me:true}]});
        window.shared=[];
        Object.defineProperty(navigator,'canShare',{value:({files})=>files?.length===1});
        Object.defineProperty(navigator,'share',{value:async({files})=>{
            const img=new Image();
            img.src=URL.createObjectURL(files[0]);
            await img.decode();
            window.shared.push([img.width,img.height,files[0].type]);
            URL.revokeObjectURL(img.src);
        }});
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    for(const scope of ['My school','Within 50 mi','State']){
        if(scope!=='My school')await quiz.getByText(scope,{exact:true}).click();
        const mine=scope==='My school';
        await quiz.getByRole('button',{name:mine?'Share my rank':'Share school rank'}).click();
        const image=quiz.locator('.sq-story img');
        await expect(image).toBeVisible();
        await expect(image).toHaveAttribute('alt',mine?'I’m #12 at East High · 1234 Elo':
            'East High is #12 '+(scope==='State'?'in the state':'within 50 miles')+' · 1234 Elo');
        await expect(quiz).not.toContainText('Private Name');
        await expect(quiz.locator('a[download]')).toHaveAttribute('href',/^blob:/);
        expect(await page.evaluate(()=>window.shared.length)).toBe(0);
        await quiz.getByRole('button',{name:'Share image'}).click();
        await expect.poll(()=>page.evaluate(()=>window.shared.splice(0))).toEqual([[1080,1920,'image/png']]);
        await quiz.getByRole('button',{name:'Back to rankings'}).click();
    }
});

test('a pending state ranking cannot share a player score as a school rating',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        DemoAPI.prototype.request=async path=>{
            if(path.includes('scope=state'))await new Promise(resolve=>{window.showState=resolve;});
            return {school:{name:'East High'},rating:1212,entries:[
                {me:true,name:'Player',rank:5,rating:1212,games:3}]};
        };
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    await expect(quiz.getByText('Share my rank')).toBeVisible();
    await quiz.getByText('State',{exact:true}).click();
    await expect(quiz.locator('[data-action=rank-share]:enabled')).toHaveCount(0,{timeout:1000});
    await page.evaluate(()=>window.showState());
    await expect(quiz.getByText('Share school rank')).toBeVisible();
});

test('only a fresh signup can claim this tab’s Elo and retry as that account',async({page})=>{
    await visitGuest(page);
    const sent = await page.evaluate(async()=>{
        const {claimGuestElo} = await import('/app/school-quiz.js');
        const key='a'.repeat(64), slot='valid:quiz-claim';
        const calls=[];
        const api={user:{id:'new'}, async request(path,options){
            calls.push([path,options.method,options.headers['X-Quiz-Guest']===key]);
            if(calls.length===1)throw new Error('offline');
            return {claimed:true};
        }};
        sessionStorage.setItem(slot,JSON.stringify({key}));
        await claimGuestElo(api);
        const prior=calls.length;
        sessionStorage.setItem(slot,JSON.stringify({key}));
        localStorage.setItem('valid:quiz-guest',key);
        await claimGuestElo(api,true);
        await claimGuestElo(api);
        await claimGuestElo(api);
        return [prior,calls,localStorage.getItem('valid:quiz-guest'),sessionStorage.getItem(slot)];
    });
    expect(sent).toEqual([0,Array(2).fill(['/school-quiz/claim','POST',true]),null,null]);
});

test('busy guest retries a start, keeps the challenge and stops on cancel',async({page})=>{
    const joins=[];
    const challenge='01234567-0123-4567-89ab-0123456789ab';
    await page.route('**/api/v1/school-quiz/guest',route=>{
        const action=route.request().postDataJSON();
        if(action.op!=='join')return route.fulfill({json:{rating:1200}});
        joins.push(action);
        return route.fulfill({status:429,headers:{'Retry-After':'1'},json:{}});
    });
    await page.goto('/app/quiz/?c='+challenge);
    await page.clock.install();
    await page.getByRole('button',{name:'Play',exact:true}).click();
    const busy=page.getByText('Lots of players. Retrying…');
    await expect(busy).toBeVisible({timeout:2500});
    await page.clock.fastForward(2500);
    await expect.poll(()=>joins.length).toBe(2);
    await expect(busy).toBeVisible();
    await page.getByRole('button',{name:'Cancel'}).click();
    await page.clock.fastForward(12000);
    await expect(page.getByRole('button',{name:'Play',exact:true})).toBeVisible();
    expect(joins).toEqual([{op:'join',challenge},{op:'join',challenge}]);
});

test('a short admission limit recovers without replaying an answer',async({page})=>{
    const actions=[];
    await page.route('**/api/v1/school-quiz/guest',route=>{
        const op=route.request().postDataJSON().op;
        if(op==='rating')return route.fulfill({json:{rating:1200}});
        actions.push(op);
        if(actions.length===2)return route.fulfill({json:{
            match:'ticket',phase:'question',index:0,mode:'human',score:0,rival_score:0,remaining:10000,selected:null,
            question:{category:'Math',prompt:'What’s 15% of 80?',options:['8','10','12','16'],flags:[]}}});
        return route.fulfill({status:429,headers:{'Retry-After':'1'},json:{}});
    });
    await visitGuest(page);
    await page.clock.install();
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.getByText('Lots of players. Retrying…')).toBeVisible();
    await page.clock.fastForward(2500);
    await page.locator('.sq-grid button').first().click();
    await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();
    await page.clock.fastForward(12000);
    expect(actions).toEqual(['join','join','answer']);
});

for(const colorScheme of ['light','dark']){
    test('shared flag answer and unranked bot level '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.setViewportSize({width:350,height:725});
        await page.route('**/api/v1/school-quiz/flags/*.png',route=>route.fulfill({contentType:'image/svg+xml',
            body:'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"><rect width="96" height="64" fill="white"/><circle cx="48" cy="32" r="19" fill="#bc002d"/></svg>'}));
        await page.route('**/api/v1/school-quiz/guest',route=>{
            const {op}=route.request().postDataJSON();
            const base={match:'demo',mode:'bot',bot_level:1200,rival:{name:'West High'},score:0,rival_score:0,
                opponent:{gender:'female',grade:10},index:0,
                question:{category:'Capitals',prompt:'Which country has Tokyo as its capital?',
                    options:['Canada','Japan','South Korea','United Kingdom'],flags:[],option_flags:['ca','jp','kr','gb']}};
            if(op==='answer')return route.fulfill({json:{...base,phase:'reveal',remaining:1800,
                selected:1,rival_selected:1,key:1,points:110,score:110,rival_score:108,rival_points:108,answer:'Japan'}});
            return route.fulfill({json:{...base,phase:'question',remaining:10000}});
        });
        await visitGuest(page);
        await page.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await expect(page.locator('.sq-elo')).toHaveCount(0);
        await expect(page.locator('.sq-pick')).toHaveCount(0);
        const japan=page.getByRole('button',{name:/Japan/});
        await japan.click();
        await expect(japan.locator('.sq-pick')).toHaveText(['You','Rival']);
        await expect(page.locator('.sq-scores')).not.toContainText(/CPU|Girl|10th|simulated/i);
        const fits=await japan.evaluate(button=>{
            const [you,rival]=button.querySelectorAll('.sq-pick');
            const range=document.createRange();
            range.selectNodeContents([...button.childNodes].find(n=>n.nodeType===Node.TEXT_NODE));
            const box=button.getBoundingClientRect(), left=you.getBoundingClientRect(), right=rival.getBoundingClientRect();
            return box.left<left.left && left.right<right.left && right.right<box.right &&
                range.getBoundingClientRect().bottom<=left.top && left.bottom<box.bottom;
        });
        expect(fits).toBe(true);
        await page.screenshot({path:info.outputPath('shared-flag-'+colorScheme+'.png')});
    });
}

for (const colorScheme of ['light','dark']) {
    test('empty standings lead back into play '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.goto('/app/?demo=1&signin=1&quiz=rankings');
        await page.evaluate(async()=>{
            const {DemoAPI}=await import('/app/demo-api.js');
            DemoAPI.prototype.request=async path=>path==='/school-quiz/play' ?
                {phase:'matched',mode:'human',matchup:true,remaining:10000} :
                {school:{name:'Roblox High School'},rating:1200,minimum_players:path.includes('scope=state')?3:1,entries:[]};
        });
        await page.getByRole('button',{name:/^sign in$/i}).click();
        const quiz=page.locator('dialog.sq');
        await expect(quiz.locator('.sq-board-home')).toContainText('Roblox High School');
        await expect(quiz.locator('.sq-board-home')).toContainText('1200 Elo');
        await expect(quiz.locator('.sq-board-empty')).toContainText('Play a ranked match');
        await expect(quiz.locator('.segmented-control .segment.active')).toHaveText('My school');
        await quiz.screenshot({path:info.outputPath('empty-school-'+colorScheme+'.png')});
        await quiz.getByText('Within 50 mi',{exact:true}).click();
        await expect(quiz.locator('.segmented-control .segment.active')).toHaveText('Within 50 mi');
        await expect(quiz.locator('.sq-board-empty')).toContainText('Schools rank by average Elo once 1 student plays.');
        await quiz.screenshot({path:info.outputPath('average-empty-'+colorScheme+'.png')});
        await quiz.getByText('State',{exact:true}).click();
        await expect(quiz.locator('.sq-board-empty')).toContainText('once 3 students play.');
        await expect(quiz.locator('.sq-row')).toHaveCount(0);
        await quiz.getByText('Play 1v1',{exact:true}).click();
        await expect(quiz.locator('.sq-matchup')).toBeVisible();
    });
}

test('CPU result shows personal Elo only when confirmed by the server',async({page},info)=>{
    await page.emulateMedia({colorScheme:'dark'});
    const result={phase:'result',mode:'bot',match:'finished',correct:4,score:450,rival_score:337,
        rival:{name:'West High'},opponent:{gender:'female',grade:10},rating:1200,change:0};
    const rated={...result,starting_rating:1200,rating:1216,change:16};
    const quiz=await openMember(page,{rating:{rating:1200},join:[rated,result]});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('.sq-change strong')).toHaveText('+16 Elo');
    await expectResultActions(quiz, true);
    expect(await page.evaluate(()=>window.starts)).toEqual(['school-quiz-cpu-elo-v1']);
    await expect(quiz).not.toContainText(/Simulated match|CPU|Unranked|Girl|10th/);
    await expect(quiz.locator('.sq-move')).toHaveCount(0);
    await page.screenshot({path:info.outputPath('cpu-result-dark.png')});
    await quiz.getByRole('button',{name:'Play again'}).click();
    await expect(quiz.getByText(/Unranked/)).toBeVisible();
    await expect(quiz.locator('.sq-change')).toHaveCount(0);
    // The same two results, read by a guest.
    let features, next=rated;
    await page.route('**/api/v1/school-quiz/guest',route=>{
        features=route.request().headers()['x-easter-egg-features'];
        return route.fulfill({json:{...next,can_transfer:true}});
    });
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.locator('h1')).toHaveText('You won! 🎉');
    await expectResultActions(page.locator('main'), false);
    expect(features).toBe('school-quiz-cpu-elo-v1');
    for(next of [result,null]){
        await expect(page.locator('main')).not.toContainText(/Simulated match|CPU|Unranked|Elo|Rating|for your school|Girl|10th/);
        if(next)await page.getByRole('button',{name:'Play again'}).click();
    }
});


async function expectResultActions(quiz, member) {
    const replay=quiz.getByRole('button',{name:'Play again',exact:true});
    const share=quiz.getByRole('button',{name:'Challenge a friend',exact:true});
    await expect(quiz.locator('.sq-main')).toHaveText(member?'Challenge a friend':'Rep my school');
    if(member){
        // The big button, then the small one right under it.
        await expect(quiz.getByRole('button',{name:'Copy link'})).toHaveCount(0);
        for(const button of [share,replay])await expect(button).toBeInViewport({ratio:1});
        const [big,little]=await Promise.all([share,replay].map(button=>button.boundingBox()));
        expect(big.height).toBeGreaterThan(little.height);
        expect(big.y+big.height).toBeLessThan(little.y);
        expect(little.height).toBeGreaterThanOrEqual(44);
        return;
    }
    const peer=quiz.getByRole('button',{name:'Rep my school',exact:true});
    await expect(quiz.getByRole('button',{name:'Rankings',exact:true})).toHaveCount(0);
    await expect(replay).toBeVisible();
    await expect(peer).toBeVisible();
    await expect(share).toBeVisible();
    const [a,b,c]=await Promise.all([replay,peer,share].map(button=>button.boundingBox()));
    expect(a.y).toBeCloseTo(b.y,0);
    expect(a.y+a.height).toBeLessThan(c.y);
    for(const button of [replay,peer]){
        await expect(button).toBeInViewport({ratio:1});
        const {width,height}=await button.boundingBox();
        expect(width).toBeGreaterThanOrEqual(120);
        expect(height).toBeGreaterThanOrEqual(48);
        await expect(button).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
}

test('fallback matchup shows school, Rival and rating without a student identity',async({page},info)=>{
    const quiz=await openMember(page,{rating:{rating:1270},join:{
        phase:'matched',match:'demo',mode:'bot',matchup:true,remaining:10000,starting_rating:1270,
        bot_level:1200,rival:{name:'West High'},opponent:{name:'Sam',gender:'male',grade:11}
    }});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    const cards=quiz.locator('.sq-matchup');
    await expect(cards).toContainText('West High');
    await expect(cards).toContainText('Rival');
    await expect(cards).not.toContainText(/CPU|Sam|Boy|11th|simulated/i);
    await expect(cards.locator('.sq-elo')).toHaveText(['1270 Elo','1200 Elo']);
    await page.screenshot({path:info.outputPath('rival-intro.png')});
});

test('a rank picture shows the schools around yours and never a classmate',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        window.drawn=[];
        const draw=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(...args){
            window.drawn.push(String(args[0]));
            return draw.apply(this,args);
        };
        DemoAPI.prototype.request=async path=>{
            const local=path.includes('scope=school');
            return {school:{name:'East High'},rating:1218,minimum_players:1,weekly:window.weekly,level:'high',locked:false,share_standings:true,
                entries:(local?['Hidden','Maya','Jordan','Private','Avery','Drew','Other']:
                ['Hidden','North High','West High','East High','Hill Prep','Lakeside','Other'])
                .map((name,i)=>({name,rank:i+1,rating:1221-i,
                    me:i===3,user_id:'never-export',profile_picture_url:null}))};
        };
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    for(const [tab,weekly] of [['My school',false],['Within 50 mi',false],['My school',true],['State',true]]){
        await page.evaluate(weekly=>{window.weekly=weekly;},weekly);
        await quiz.getByText(tab,{exact:true}).click();
        await page.evaluate(()=>{window.drawn=[];});
        await quiz.getByRole('button',{name:tab==='My school'?'Share my rank':'Share school rank'}).click();
        await expect(quiz.locator('.sq-story img')).toBeVisible();
        const drawn=await page.evaluate(()=>window.drawn);
        expect(drawn).toEqual(expect.arrayContaining(tab==='My school'?
            ['Me']:['North High','West High','East High','Hill Prep','Lakeside']));
        expect(drawn.join(' ')).not.toMatch(/Hidden|Other|Private|Maya|Jordan|Avery|Drew|never-export/);
        expect(drawn).toContain('1218');
        expect(drawn).toContain(weekly?'This week':tab==='My school'?'Elo':'Average Elo');
        if(weekly && tab==='State')expect(drawn).toContain('High schools in the state');
        if(process.env.QUIZ_RENDER_DIR && test.info().project.name==='android'){
            for(const colorScheme of ['light','dark']){
                await page.emulateMedia({colorScheme});
                await page.screenshot({path:process.env.QUIZ_RENDER_DIR+'/rank-'+tab.replaceAll(' ','-')+'-'+colorScheme+'.png'});
            }
        }
        await quiz.getByRole('button',{name:'Back to rankings'}).click();
    }
});

test('Story accepts an exportable school logo and falls back when unavailable',async({page})=>{
    await page.goto('/app/?demo=1&signin=1');
    const cases=await page.evaluate(async()=>{
        const {rankStory}=await import('/quiz/rank-story.js');
        const drawn=[];
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=function(img,...args){
            drawn.push(img.src);
            return draw.call(this,img,...args);
        };
        const results=[];
        for(const logo of ['/quiz/brain.svg','/quiz/missing.png',undefined]){
            const {file}=await rankStory({school:'East High',rank:4,rating:1218,scope:'nearby',logo});
            results.push([file.type,file.size>0,drawn.splice(0).length]);
        }
        return results;
    });
    expect(cases).toEqual([['image/png',true,1],['image/png',true,0],['image/png',true,0]]);
});

test('ten Games slots show the next icon and scroll to the last playable game', async ({page}) => {
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async release => {
        const {DemoAPI} = await import('/app/demo-api.js');
        const games = Array.from({length: 11}, (_, i) => ({
            release: {...release, id:i.toString(16).repeat(64), title:'Game ' + (i+1)}
        }));
        DemoAPI.prototype.getWeeklyGame = async () => ({release, discovery_required:false, games});
        window.rankRequests = [];
        const ranks = new Promise(resolve => { window.finishRanks = resolve; });
        DemoAPI.prototype.getWeeklyGameLeaderboard = async id => {
            window.rankRequests.push(id);
            return ranks;
        };
    }, release);
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const row = page.locator('#weeklyGameRoot .weekly-game-tile-row');
    const games = row.locator('.weekly-game-tile');
    await expect(games).toHaveCount(10, {timeout:4000});
    await expect(games.nth(2)).toBeInViewport({ratio:0.95});
    await expect(games.nth(3)).toBeInViewport({ratio:0.35});
    await expect(games.last()).not.toBeInViewport();
    expect(await page.evaluate(() => window.rankRequests.length)).toBeLessThanOrEqual(3);
    await page.emulateMedia({reducedMotion:'reduce'});
    const more = page.getByRole('button',{name:'More games'});
    await expect(more).toBeVisible({timeout:2000});
    for (const index of [3,6,9]) {
        await more.click();
        await expect(games.nth(index)).toBeInViewport({ratio:0.95});
    }
    const back = page.getByRole('button',{name:'Back to first game'});
    await back.click();
    await expect(games.first()).toBeInViewport({ratio:0.95});
    await row.evaluate(el => el.scrollLeft = el.scrollWidth);
    await expect(back).toBeVisible();
    await expect(games.last()).toBeInViewport({ratio:0.95});
    await games.last().focus();
    await page.evaluate(() => window.finishRanks({entries:[], me:{rank:4}}));
    await expect(games.first()).toHaveAccessibleName(/#4/);
    await expect(games.last()).toBeFocused();
    await expect(games.last()).toBeInViewport({ratio:0.95});
    await games.last().click();
    await expect(page.getByRole('dialog',{name:'Game of the Week'})).toContainText('Game 10');
});

// The weekly school score, challenges and practice rounds.
const code='f301ddc1-f58c-4869-937b-42db879f3321';
const lincoln={id:1,name:'Lincoln High',logo:null};
const liveResult=(more={})=>({phase:'result',match:'live-1',mode:'human',weekly:true,score:480,rival_score:365,correct:4,result:'win',
    starting_rating:1200,rating:1216,change:16,school:lincoln,rival:{id:2,name:'Roosevelt High'},...more});
const weeklyStanding=(more={})=>({school:lincoln,scope:'nearby',level:'high',score:1480,rank:7,of:41,seats:0,
    next:{name:'Roosevelt High',points:12},you:{best:480,place:3,counts:true},ends_in:302400,...more});
const oneDeck={v:1,decks:[{questions:Array.from({length:5},(_,i)=>({category:'Math',prompt:'Practice '+(i+1)+'?',
    options:['Right '+i,'B'+i,'C'+i,'D'+i],correct:0})),rival:[[1,300],[1,300],[1,300],[1,300],[0,9000]]}]};

// Collect the anonymous counts. They must never hold up or break a screen.
async function countCalls(page) {
    const events=[];
    await page.route('**/api/v1/school-quiz/count',route=>{
        events.push(route.request().postDataJSON());
        return route.fulfill({status:500,body:''});
    });
    return events;
}
// Open the signed-in game over a small fake API. An answer may be an error status or a list of answers.
async function openMember(page, answers, options={}) {
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async({answers,options})=>{
        const {openQuiz}=await import('/app/school-quiz.js');
        window.calls=[];
        window.starts=[];
        window.chatReads=[];
        const give=async key=>{
            let value=answers[key];
            if(Array.isArray(value))value=value.length>1?value.shift():value[0];
            if(value==='wait')await new Promise(resolve=>{window.release=resolve;value=answers[key+'Later'];});
            if(value===undefined)value=404;
            if(typeof value==='number')throw Object.assign(new Error('No'),{status:value,retryAfterSeconds:answers.retryAfter});
            return structuredClone(value);
        };
        const chat=c=>({status:'active',membership_status:'accepted',accepted_count:2,name:null,member_previews:[],...c});
        openQuiz({profile(){},...options,config:()=>({enable_chats:!!options.chats,enable_web_chats:true}),
            me:()=>({profile_picture_url:'/quiz/brain.svg',school_name:options.school}),api:{user:{id:'me'},sessionRevision:1,assetURL:url=>url,
            getChats:async(owner,limit,offset)=>{
                window.chatReads.push(offset);
                return {items:(options.chats || []).slice(offset,offset+limit).map(chat)};
            },
            sendChatMessage:async(owner,id,{body})=>{ window.calls.push({op:'send',id,body}); return {}; },request:(path,init)=>{
            const body=init?.body && JSON.parse(init.body);
            window.calls.push(body?.op ? body : path);
            if(body?.op==='join')window.starts.push(init.headers['X-Easter-Egg-Features']);
            return give(body?.op?body.op:/scope=/.test(path)?/scope=(\w+)/.exec(path)[1]:/school-quiz\/([\w-]+)/.exec(path)[1]);
        }}});
    },{answers,options});
    return page.locator('dialog.sq');
}
const calls=page=>page.evaluate(()=>window.calls);

test('a live win fills the rank card without moving the screen, then shares and opens the board',async({page})=>{
    const events=await countCalls(page);
    const quiz=await openMember(page,{join:liveResult(),standing:[weeklyStanding({rank:9}),'wait'],
        standingLater:weeklyStanding({move:{from:9,gain:112}}),
        nearby:{weekly:true,school:lincoln,level:'high',rating:1216,ends_in:3600,last:null,entries:[{...lincoln,rating:1480,rank:7,me:true,seats:0}]}});
    await expect(quiz.locator('.sq-current')).toHaveText('Lincoln High is #9 this week');
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.getByRole('heading',{name:/You won/})).toBeFocused();
    // Everything but the card is ready at once.
    await expect(quiz.locator('.sq-rank')).toBeEmpty();
    await expect(quiz.locator('.sq-main')).toHaveText('Challenge a friend');
    await expect(quiz.getByText('Rating 1216 (+16)')).toBeVisible();
    await expect(quiz).not.toContainText(/Elo/);
    await page.evaluate(()=>window.release());
    await expect(quiz.locator('.sq-rank')).toContainText('Up from #9. You added 112.');
    await expect(quiz.locator('.sq-place')).toHaveText('#7');
    expect((await calls(page)).filter(call=>String(call).includes('standing?'))).toEqual(['/school-quiz/standing?match=live-1']);
    await quiz.getByRole('button',{name:'Share school rank'}).click();
    await expect(quiz.locator('.sq-story img')).toHaveAttribute('alt','Lincoln High is #7 within 50 miles · 1480 points this week');
    const saved=page.waitForEvent('download');
    await quiz.getByRole('link',{name:'Save image'}).click();
    await saved;
    await quiz.getByRole('button',{name:'Back',exact:true}).click();
    await expect(quiz.locator('.sq-place')).toHaveText('#7');
    expect((await calls(page)).filter(call=>String(call).includes('standing?'))).toHaveLength(1);
    await quiz.locator('.sq-rank-open').click();
    await expect(quiz.locator('[aria-pressed=true]')).toHaveText('Within 50 mi');
    await expect(quiz.locator('.sq-week')).toContainText('New week tonight');
    await expect.poll(()=>events.map(event=>event.event)).toEqual(['open','card_share']);
    expect(events[0]).toEqual({event:'open',surface:'web',link:false});
});

for(const [width,height] of [[390,844],[320,568]]){
    test('the rank card reserves its space at '+width,async({page})=>{
        await page.setViewportSize({width,height});
        const long='Thomas Jefferson High School for Science and Technology';
        const quiz=await openMember(page,{rating:{rating:1200},join:liveResult(),standing:[404,'wait'],
            standingLater:weeklyStanding({school:{id:1,name:long},rank:112,move:{from:140,gain:112},next:{name:'Benjamin Franklin Senior High School',points:120}})});
        await quiz.getByRole('button',{name:'Play 1v1'}).click();
        await page.evaluate(()=>document.fonts.ready);
        await expect(quiz.locator('.sq-rank')).toBeEmpty();
        const boxes=()=>quiz.locator('h1,.sq-scores,.sq-rank,.sq-main,.sq-share').evaluateAll(els=>els.map(el=>{
            const {x,y,width,height}=el.getBoundingClientRect();
            return [x,y,width,height];
        }));
        const before=await boxes();
        await page.evaluate(()=>window.release());
        await expect(quiz.locator('.sq-place')).toHaveText('#112');
        expect(await boxes()).toEqual(before);
        for(const name of ['Play again','Challenge a friend'])await expect(quiz.getByRole('button',{name,exact:true})).toBeInViewport({ratio:1});
        // One sentence for a screen reader, once. The counting number stays silent.
        await expect(quiz.locator('[aria-live]')).toHaveText(long+' is #112. Up from #140. You added 112. 120 points behind Benjamin Franklin Senior High School');
        expect(await quiz.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    });
}

test('rank card words cover every standing',async({page})=>{
    const cases=[
        [{move:{from:9,gain:112}},['Up from #9. You added 112.','12 points behind Roosevelt High']],
        [{move:{from:7,gain:112},next:{name:'Roosevelt High',points:1}},['You added 112.','1 point behind Roosevelt High']],
        [{},['Your best this week is 480.','12 points behind Roosevelt High']],
        [{rank:1,next:null},['Your best this week is 480.','Top of the board']],
        [{seats:2,move:{from:null,gain:480}},['You added 480.','2 spots open. Bring a friend.']],
        [{seats:1},['Your best this week is 480.','1 spot open. Bring a friend.']],
        [{rank:null,score:0,seats:5,you:{best:null}},['Take the first spot']],
    ];
    const quiz=await openMember(page,{rating:{rating:1200},join:liveResult(),
        standing:[404,...cases.map(([more])=>weeklyStanding(more)),weeklyStanding({scope:'state',level:'middle'})]});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    for(const [,lines] of cases){
        await expect(quiz.locator('.sq-rank-lines>span')).toHaveText(lines);
        await expect(quiz.locator('.sq-rank small')).toHaveText('High schools within 50 mi');
        await quiz.getByRole('button',{name:'Play again'}).click();
    }
    await expect(quiz.locator('.sq-rank small')).toHaveText('Middle schools in your state');
    await expect(quiz.locator('.sq-rank-open')).toHaveAttribute('data-action','state');
});

test('without weekly scores the rating card takes the same space and opens the board',async({page})=>{
    const quiz=await openMember(page,{rating:{rating:1200},join:liveResult(),standing:404,school:{school:lincoln,rating:1216,entries:[]}});
    await expect(quiz.locator('.sq-current')).toHaveText('Your Elo 1200');
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('.sq-change strong')).toHaveText('+16 Elo');
    await expect(quiz.locator('.sq-rank')).toHaveCount(0);
    await expect(quiz.getByText(/^Rating/)).toHaveCount(0);
    await quiz.locator('.sq-change').click();
    await expect(quiz.locator('.sq-board-home')).toContainText('1216 Elo');
});

test('a loss by 60 or less was close',async({page})=>{
    const lost=rival_score=>liveResult({result:'loss',score:400,rival_score});
    const quiz=await openMember(page,{join:[lost(460),lost(461),liveResult({result:'loss',score:400,rival_score:400,tiebreak_ms:40})],standing:weeklyStanding()});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('h1')).toHaveText('So close');
    await quiz.getByRole('button',{name:'Play again'}).click();
    await expect(quiz.locator('h1')).toHaveText('You lost');
    await quiz.getByRole('button',{name:'Play again'}).click();
    await expect(quiz.locator('h1')).toHaveText('So close');
    await expect(quiz.getByText('Slower by 40 ms on correct answers')).toBeVisible();
});

test('a named challenge shows the score to beat and leads into a live game',async({page})=>{
    const events=await countCalls(page);
    await page.addInitScript(()=>{
        window.sent=[];
        Object.defineProperty(navigator,'share',{value:async payload=>{window.sent.push(payload);}});
    });
    const duel=more=>liveResult({mode:'friend',weekly:undefined,starting_rating:undefined,rival:null,...more});
    const link='https://validapp.lol/quiz/c/01234567-0123-4567-89ab-0123456789ab';
    const quiz=await openMember(page,{rating:{rating:1200,target:480,challenger:{name:'Maya',profile_picture_url:'/quiz/trophy.svg'}},
        join:[duel({score:512,rival_score:480}),liveResult()],standing:weeklyStanding(),
        share:{challenge:'01234567-0123-4567-89ab-0123456789ab',link}},{challenge:code});
    await expect(quiz.locator('h1')).toHaveText('Can you beat Maya?');
    await expect(quiz.locator('.sq-hero .sq-avatar img')).toHaveCount(1);
    await expect(quiz.getByText('Maya will see your score.')).toBeVisible();
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    await expect(quiz.locator('h1')).toHaveText('You beat Maya!');
    await expect(quiz.locator('.sq-scores')).toContainText('Maya');
    await expect(quiz.getByText('Live games count for your school.')).toBeVisible();
    await expect(quiz).not.toContainText(/Unranked|Elo|Rating/);
    // Nobody to send a rematch to: the score goes on to someone else.
    await expect(quiz.getByRole('button',{name:'Rematch'})).toHaveCount(0);
    await quiz.getByRole('button',{name:'Challenge a friend'}).click();
    await page.locator('.fy-share-sheet [data-fy-app=more]').click();
    await expect.poll(()=>page.evaluate(()=>window.sent)).toEqual([{text:'Can you beat me in Smartest School?',url:link}]);
    await page.locator('.fy-share-sheet').getByRole('button',{name:'Close'}).click();
    await quiz.getByRole('button',{name:'Play again'}).click();
    await expect(quiz.locator('.sq-place')).toHaveText('#7');
    expect((await calls(page)).filter(call=>call.op==='join')).toEqual([{op:'join',challenge:code},{op:'join'}]);
    await expect.poll(()=>events).toEqual([{event:'link_open',surface:'web',link:true},{event:'link_share',surface:'web',link:true}]);
});

for(const [name,outcome,title] of [['Maya','loss','Maya still has it'],['Maya','draw','Dead even'],[null,'win','You beat it!'],[null,'loss','Still standing'],[null,'draw','Dead even']]){
    test('challenge '+outcome+(name?' against a name':' without a name'),async({page})=>{
        const quiz=await openMember(page,{rating:{target:480,...(name&&{challenger:{name}})},
            join:liveResult({mode:'friend',weekly:undefined,result:outcome,score:450,rival_score:480})},{challenge:code});
        await expect(quiz.locator('h1')).toHaveText(name?'Can you beat Maya?':'Can you beat me?');
        await expect(quiz.locator('.sq-seen')).toHaveText(name?'Maya will see your score.':'They’ll see your score.');
        await quiz.getByRole('button',{name:'Play',exact:true}).click();
        await expect(quiz.locator('h1')).toHaveText(title);
    });
}

test('a guest plays a challenge without reading whose it is, and nothing about a school',async({page})=>{
    const bodies=[];
    await page.route('**/api/v1/school-quiz/guest',route=>{
        const body=route.request().postDataJSON();
        bodies.push(body);
        return route.fulfill({json:{phase:'result',match:'m',mode:'friend',result:'win',score:512,rival_score:480,correct:5}});
    });
    await page.goto('/quiz/?c='+code);
    await expect(page.locator('h1')).toHaveText('Can you beat me?');
    await expect(page.getByText(/see your score|Elo/)).toHaveCount(0);
    expect(await page.evaluate(()=>localStorage.getItem('valid:quiz-guest'))).toBeNull();
    await page.getByRole('button',{name:'Play',exact:true}).click();
    await expect(page.locator('h1')).toHaveText('You beat it!');
    await expect(page.getByRole('button')).toHaveText(['Play 1v1','Send yours back','']);
    await expect(page.getByText('Challenges are for bragging.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/your school|count|Elo|Rating|Someone/);
    expect(bodies).toEqual([{op:'join',challenge:code}]);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect.poll(()=>bodies.at(-1)).toEqual({op:'join'});
});

test('a guest sees what their score would do for a school, and the hand-off survives',async({page})=>{
    const events=await countCalls(page);
    const keys=[];
    let standing=weeklyStanding({you:{best:412,place:4,counts:true}});
    await page.route('**/api/v1/school-quiz/guest',route=>{
        keys.push(route.request().headers()['x-quiz-guest']);
        return route.fulfill({json:liveResult({school:null,score:412,can_transfer:true})});
    });
    await page.route('**/api/v1/school-quiz/guest-standing?*',route=>{
        keys.push(route.request().headers()['x-quiz-guest']);
        expect(new URL(route.request().url()).search).toBe('?school=1');
        return standing?route.fulfill({json:standing}):route.fulfill({status:404,json:{}});
    });
    await page.route('**/highschools/search?*',route=>{
        expect(route.request().headers()['x-quiz-guest']).toBeUndefined();
        return route.fulfill({json:{schools:[{...lincoln,city:'Springfield',state:'OR'}]}});
    });
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.locator('main')).not.toContainText(/Rating|Elo|for your school/);
    await page.getByRole('button',{name:'Rep my school'}).click();
    await page.getByRole('searchbox').fill('Lin');
    await page.getByRole('button',{name:/Lincoln High/}).click();
    await expect(page.locator('h2')).toHaveText('Your 412 puts Lincoln High at #7');
    await expect(page.getByText('Join Valid to make it count.')).toBeVisible();
    expect(new Set(keys).size).toBe(1);
    // The chosen school is remembered, and each answer has its own words.
    const count='Join Valid to make it count.', join='Join Valid to play for your school.';
    for(const [answer,words,under] of [[weeklyStanding({you:{best:412,place:null,counts:false}}),'Lincoln High is #7 this week',join],
        [weeklyStanding({you:{best:412,place:2,counts:true},move:{from:7,gain:90}}),'Your 412 helps Lincoln High',count],
        [weeklyStanding({you:{best:412,place:2,counts:true},move:{from:9,gain:90}}),'Your 412 puts Lincoln High at #7',count],
        [weeklyStanding({you:{best:null}}),'Lincoln High is #7 this week',join],[weeklyStanding({rank:null,you:{best:null}}),'Take the first spot for Lincoln High',join],
        [null,'Lincoln High',join]]){
        standing=answer;
        await page.getByRole('button',{name:'Close'}).click();
        await page.getByRole('button',{name:'Rep my school'}).click();
        await expect(page.locator('h2')).toHaveText(words);
        await expect(page.locator('.sq-claim p')).toHaveText(under);
    }
    await page.route('**/app/?signup=1*',route=>route.fulfill({contentType:'text/html',body:'<p>Joined</p>'}));
    await page.getByRole('link',{name:'Join Valid'}).click();
    await expect(page.getByText('Joined')).toBeVisible();
    expect(await page.evaluate(()=>[JSON.parse(sessionStorage.getItem('valid:quiz-claim')),JSON.parse(sessionStorage.getItem('valid:quiz-school'))]))
        .toEqual([{key:keys[0]},{id:1,name:'Lincoln High'}]);
    await expect.poll(()=>events.map(event=>event.event)).toEqual(['open','join_tap']);
});

const iPhone=os=>`Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1`;
const STORE='https://apps.apple.com/us/app/valid-compliment-classmates/id6755367062';
for(const [name,userAgent,inApp] of [['an iPhone',iPhone('18_2'),true],['an iPhone too old for the app',iPhone('18_1'),false],
    ['an Android phone','Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',false]])
    test(`Join Valid ${inApp ? 'goes to the app' : 'signs up here'} and promises no score on ${name}`,async({browser,baseURL})=>{
        const context=await browser.newContext({userAgent,baseURL,serviceWorkers:'block',viewport:{width:390,height:844}});
        const page=await context.newPage(), events=[];
        let standing=null;
        await page.route('**/api/v1/school-quiz/count',route=>{ events.push(route.request().postDataJSON().event); return route.fulfill({status:204,body:''}); });
        await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:route.request().postDataJSON().op==='rating'
            ?{rating:1200}:liveResult({school:null,score:412,can_transfer:true})}));
        await page.route('**/api/v1/school-quiz/guest-standing?*',route=>standing?route.fulfill({json:standing}):route.fulfill({status:404,json:{}}));
        await page.route('**/highschools/search?*',route=>route.fulfill({json:{schools:[{...lincoln,city:'Springfield',state:'OR'}]}}));
        await page.route(/apps\.apple\.com|\/app\/\?signup=1/,route=>route.fulfill({contentType:'text/html',body:'<p>Joined</p>'}));
        await visitGuest(page);
        await page.getByRole('button',{name:'Play 1v1'}).click();
        const join=page.getByRole('link',{name:'Join Valid'});
        const own='Join Valid to play for your school.';
        for(const [answer,title,under] of [
            [weeklyStanding({you:{best:412,place:2,counts:true},move:{from:9,gain:90}}),
                ...inApp?['Lincoln High is #9 this week',own]:['Your 412 puts Lincoln High at #7','Join Valid to make it count.']],
            [null,'Lincoln High',own]]){
            standing=answer;
            await page.getByRole('button',{name:'Rep my school'}).click();
            await expect(join).toHaveAttribute('href',inApp?STORE:'/app/?signup=1&quiz=rankings');
            // The chosen school is remembered the second time.
            if(answer) {
                await page.getByRole('searchbox').fill('Lin');
                await page.getByRole('button',{name:/Lincoln High/}).click();
            }
            await expect(page.locator('h2')).toHaveText(title);
            await expect(page.locator('.sq-claim p')).toHaveText(under);
            if(answer) await page.getByRole('button',{name:'Close'}).click();
        }
        await join.click();
        await expect(page.getByText('Joined')).toBeVisible();
        expect(page.url()).toBe(inApp?STORE:new URL('/app/?signup=1&quiz=rankings',baseURL).href);
        await expect.poll(()=>events).toEqual(['open','join_tap']);
        if(!inApp) expect(await page.evaluate(()=>sessionStorage.getItem('valid:quiz-claim'))).toContain('"key"');
        await context.close();
    });

for(const [name,userAgent,inApp] of [['an iPhone',iPhone('18_2'),true],
    ['an Android phone','Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',false]])
    test('a guest’s result leads with Join Valid when the server asks for it, on '+name,async({browser,baseURL},info)=>{
        const context=await browser.newContext({userAgent,baseURL,serviceWorkers:'block',viewport:{width:390,height:844}});
        const page=await context.newPage(), asked=[];
        const events=await countCalls(page);
        await page.addInitScript(()=>{
            window.sent=[];
            Object.defineProperty(navigator,'share',{value:async payload=>{window.sent.push(payload);}});
        });
        const finished={phase:'result',match:'m',result:'win',score:458,rival_score:455,correct:4,tiles:[22,30,25,null,37],join_first:true};
        const rated={mode:'human',starting_rating:1200,rating:1213,change:13};
        let result;
        page.on('request',request=>asked.push(new URL(request.url()).pathname));
        await page.route('**/api/v1/school-quiz/guest',route=>{
            const {op}=route.request().postDataJSON();
            return route.fulfill({json:op==='share'?{challenge:code,link:sharedLink}:op==='rating'?{rating:1200,target:455}:result});
        });
        await page.route(/apps\.apple\.com|\/app\/\?signup=1/,route=>route.fulfill({contentType:'text/html',body:'<p>Joined</p>'}));
        const outcome=page.locator('.sq-outcome'), old=/Elo|Rating|Unranked|bragging|count for your school/;
        for(const [title,more] of [['You beat it!',{mode:'friend'}],['You won! 🎉',rated],['You won! 🎉',{...rated,weekly:true}],['You won! 🎉',{mode:'bot'}]]){
            result={...finished,...more};
            await page.goto('/quiz/'+(more.mode==='friend'?'?c='+code:''));
            await page.getByRole('button',{name:more.mode==='friend'?'Play':'Play 1v1',exact:true}).click();
            await expect(page.locator('h1')).toHaveText(title);
            await expect(outcome).toContainText('4 of 5 in 11.4 seconds');
            await expect(outcome).toContainText('Join Valid to play for your school.');
            await expect(outcome).not.toContainText(old);
            await expect(page.getByRole('button')).toHaveText(['Challenge a friend','Play again']);
        }
        const join=page.getByRole('link',{name:'Join Valid'});
        for(const [colorScheme,height] of [['light',844],['dark',844],['light',568]]){
            await page.emulateMedia({colorScheme});
            await page.setViewportSize({width:height===568?320:390,height});
            const [big,one,two]=await Promise.all([join,page.locator('[data-action=share]'),page.locator('[data-action=again]')].map(el=>el.boundingBox()));
            expect(big.y+big.height).toBeLessThan(one.y);
            expect(one.y).toBe(two.y);
            expect(one.x+one.width).toBeLessThan(two.x);
            expect(Math.abs(one.width-two.width)).toBeLessThan(1);
            expect(Math.min(one.height,two.height)).toBeGreaterThanOrEqual(44);
            await expect(page.locator('[data-action=again]')).toBeInViewport({ratio:1});
            await page.evaluate(()=>document.fonts.ready);
            await page.screenshot({path:info.outputPath(`guest-${height}-${colorScheme}.png`)});
        }
        await page.locator('[data-action=share]').click();
        await expect.poll(()=>page.evaluate(()=>window.sent)).toEqual([{text:'🟩🟩🟩⬛🟩 Can you beat me?',url:sharedLink}]);
        // A list of scores is for members.
        expect(asked.filter(path=>/scores|standing/.test(path))).toEqual([]);
        await expect(join).toHaveAttribute('href',inApp?STORE:'/app/?signup=1&quiz=rankings');
        await join.click();
        await expect(page.getByText('Joined')).toBeVisible();
        if(!inApp)expect(await page.evaluate(()=>sessionStorage.getItem('valid:quiz-claim'))).toContain('"key"');
        await expect.poll(()=>events.at(-1).event).toBe('join_tap');
        // Without that word the result stays as it was, and so does practice.
        result={...finished,...rated,tiles:undefined,join_first:undefined};
        await page.goto('/quiz/');
        await page.getByRole('button',{name:'Play 1v1'}).click();
        await expect(page.getByRole('button',{name:'Rep my school'})).toBeVisible();
        await expect(outcome).not.toContainText(/Elo|Rating|for your school/);
        await expect(join).toHaveCount(0);
        await context.close();
    });

test('only a start after that line was on screen lets the maker see a name',async({page})=>{
    const friend=liveResult({mode:'friend',weekly:undefined,rival:null,score:512,rival_score:480});
    const told='school-quiz-cpu-elo-v1, school-quiz-results-v1', untold='school-quiz-cpu-elo-v1';
    for(const [rating,words] of [[{target:480,seen:true},'They’ll see your score.'],[{target:480},'They’ll see your score.'],
        [{target:480,seen:false},''],['wait',''],[429,'']]){
        const quiz=await openMember(page,{rating,join:friend},{challenge:code});
        if(rating!=='wait')await expect(quiz.locator('h1')).toHaveText('Can you beat me?');
        await expect(quiz.locator('.sq-seen')).toHaveText(words);
        await quiz.getByRole('button',{name:'Play',exact:true}).click();
        await expect(quiz.locator('h1')).toHaveText('You beat it!');
        expect(await page.evaluate(()=>window.starts)).toEqual([words?told:untold]);
    }
    // A normal game never says it either.
    const quiz=await openMember(page,{standing:weeklyStanding(),join:liveResult()});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('h1')).toHaveText(/You won/);
    expect(await page.evaluate(()=>window.starts)).toEqual([untold]);
});

test('a member who hides their school is never told that a game counts for it',async({page})=>{
    const you={best:480,place:null,counts:false,hidden:true};
    let quiz=await openMember(page,{standing:weeklyStanding({rank:null,score:0,seats:5,next:null,you}),join:liveResult()});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('.sq-rank-lines')).toHaveText('Your best this week is 480.5 spots open. Bring a friend.');
    quiz=await openMember(page,{standing:weeklyStanding({rank:null,score:0,seats:5,next:null,you})});
    await expect.poll(async()=>(await calls(page)).length).toBe(1);
    await expect(quiz).not.toContainText('Take the first spot');
    for(const [tab,words] of [['school','No games yet this week'],['nearby','No schools ranked nearby yet'],['state','No schools ranked in your state yet']]){
        const board={weekly:true,school:lincoln,level:'high',rating:1216,ends_in:3600,hidden:true,entries:[]};
        quiz=await openMember(page,{standing:404,rating:{rating:1216},school:board,nearby:board,state:board});
        await quiz.getByRole('button',{name:'Rankings'}).click();
        await quiz.locator(`[data-action=${tab}]`).click();
        await expect(quiz.locator('.sq-board-empty')).toHaveText(words);
    }
    quiz=await openMember(page,{rating:{target:480,seen:true,hidden:true},
        join:liveResult({mode:'friend',weekly:undefined,rival:null,score:512,rival_score:480})},{challenge:code});
    await expect(quiz.locator('h1')).toHaveText('Can you beat me?');
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    await expect(quiz.getByText('Challenges are for bragging.')).toBeVisible();
    await expect(quiz).not.toContainText(/for your school|for Lincoln High/);
    await expect(quiz.locator('.sq-main')).toHaveText('Challenge a friend');
});

test('the home line never holds up Play and names what to do next',async({page})=>{
    const quiz=await openMember(page,{standing:'wait',standingLater:weeklyStanding(),join:{phase:'matched',mode:'human',matchup:true,remaining:10000}});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('.sq-matchup')).toBeVisible();
    await page.evaluate(()=>window.release());
    await expect(quiz.locator('.sq-matchup')).toBeVisible();
    for(const [answer,words] of [[weeklyStanding({rank:null,score:0}),'Take the first spot for Lincoln High'],[403,'Join a school to play']]){
        const next=await openMember(page,{standing:answer});
        await expect(next.locator('.sq-current')).toHaveText(words);
        await expect(next.locator('.sq-dares')).toBeEmpty();
    }
});

test('home leads to the people who played your challenge, and the same link goes out again',async({page})=>{
    await page.addInitScript(()=>{
        window.sent=[];
        Object.defineProperty(navigator,'share',{value:async payload=>{window.sent.push(payload);}});
    });
    const entry=(name,score,result)=>({name,score,result,profile_picture_url:null});
    const quiz=await openMember(page,{standing:weeklyStanding({challenge:{id:code,plays:3,beat:1}}),
        results:{challenge:code,score:480,plays:12,wins:9,entries:[entry('Sam',512,'loss'),entry(null,391,'win'),entry('<b>Riley</b>',480,'draw')]}});
    await quiz.getByRole('button',{name:'3 played your challenge'}).click();
    await expect(quiz.locator('header')).toContainText('Your challenge');
    await expect(quiz.locator('.sq-tally')).toHaveText('12 played9 couldn’t beat you');
    await expect(quiz.locator('.sq-row')).toHaveText([/Sam\s*Beat you\s*512/,/Someone\s*You won\s*391/,/<b>Riley<\/b>\s*Tied\s*480/]);
    // No friend in the list to play again, so a new game stays one tap away.
    await expect(quiz.getByRole('button',{name:'Play again'})).toBeVisible();
    await quiz.getByRole('button',{name:'Challenge a friend'}).click();
    await page.locator('.fy-share-sheet [data-fy-app=more]').click();
    await expect.poll(()=>page.evaluate(()=>window.sent.map(share=>share.url))).toEqual([new URL('/quiz/?c='+code,page.url()).href]);
    expect((await calls(page)).some(call=>call.op==='share')).toBe(false);
    const single=await openMember(page,{standing:weeklyStanding({challenge:{id:code,plays:1,beat:0}}),results:404});
    await single.getByRole('button',{name:'Someone played your challenge'}).click();
    await expect(single.getByText('Quiz unavailable')).toBeVisible();
    await expect(single.getByRole('button',{name:'New match'})).toBeVisible();
});

// Made-up people and their chats.
const fernhill={id:1,name:'Fernhill College',logo:null}, oakmere={id:2,name:'Oakmere College',logo:null};
const sharedLink='https://validapp.lol/quiz/c/'+code;
const direct=(id,name)=>({id:'chat-'+id,display_name:name,pair_display_name:name,pair_profile_picture_url:'/quiz/trophy.svg',
    member_previews:[{user_id:id,profile_picture_url:'/quiz/trophy.svg'}]});
const bookClub={id:'chat-book',name:'Book club',display_name:'Book club',accepted_count:4,member_previews:[{user_id:'maya'},{user_id:'eli'}]};
const collegeWin=(more={})=>liveResult({weekly:undefined,score:459,rival_score:338,school:fernhill,rival:oakmere,...more});
const tiles=[18,24,null,31,29];
const sheetOf=page=>page.locator('dialog.fy-share-sheet');
const sends=async page=>(await calls(page)).filter(call=>call.op==='send').map(({id,body})=>[id,body]);

test('a score goes to the picked chats as a link alone, and to other apps with its words',async({page})=>{
    const events=await countCalls(page);
    await page.addInitScript(()=>{
        window.sent=[];
        Object.defineProperty(navigator,'share',{value:async payload=>{window.sent.push(payload);}});
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.sent.push(text);}}});
    });
    const quiz=await openMember(page,{rating:{rating:1200},join:collegeWin(),share:{challenge:code,link:sharedLink}},
        {chats:[bookClub,direct('eli','Eli Stone'),direct('maya','Maya Reyes')]});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await quiz.getByRole('button',{name:'Challenge a friend'}).click();
    const sheet=sheetOf(page);
    await expect(sheet.getByRole('heading')).toHaveText('Challenge a friend');
    await expect(sheet.locator('header p')).toHaveText('Can you beat me?');
    await expect(sheet.locator('.fy-share-chat-name')).toHaveText(['Book club','Eli','Maya']);
    // Nobody is picked for you, and a score has no post to report or hide.
    await expect(sheet.locator('[data-fy-send]')).toBeHidden();
    await expect(sheet.locator('[data-fy-post-actions]')).toHaveCount(0);
    await sheet.locator('[data-fy-copy]').click();
    await sheet.locator('[data-fy-app=more]').click();
    await expect.poll(()=>page.evaluate(()=>window.sent)).toEqual([sharedLink,
        {text:'Can you beat me in Smartest School?',url:sharedLink}]);
    for(const name of ['Book club','Maya'])await sheet.locator('.fy-share-chat',{hasText:name}).click();
    await sheet.getByRole('button',{name:'Send to 2'}).click();
    await expect(sheet).toHaveCount(0);
    expect(await sends(page)).toEqual([['chat-book',sharedLink],['chat-maya',sharedLink]]);
    // A copy, an app and one Send. Two chats in it are still one.
    await expect.poll(()=>events.filter(event=>event.event==='link_share').length).toBe(3);
    // The same link goes out again without asking for another.
    await quiz.getByRole('button',{name:'Challenge a friend'}).click();
    await expect(sheetOf(page)).toBeVisible();
    expect((await calls(page)).filter(call=>call.op==='share')).toHaveLength(1);
});

test('home sends the best game of the week, and sets a score first without one',async({page})=>{
    let quiz=await openMember(page,{rating:{rating:1216},best:{score:480,challenge:code,link:sharedLink}},{chats:[direct('eli','Eli Stone')]});
    await expect(quiz.getByRole('button')).toHaveText(['×','Play 1v1','Challenge a friend','Rankings']);
    await quiz.getByRole('button',{name:'Challenge a friend'}).click();
    await expect(sheetOf(page).locator('header p')).toHaveText('Can you beat me?');
    await sheetOf(page).getByRole('button',{name:'Close'}).click();
    await expect(quiz.getByText('Which school is the smartest?')).toBeVisible();
    expect((await calls(page)).filter(call=>call.op)).toEqual([{op:'rating'}]);

    quiz=await openMember(page,{rating:{rating:1216},share:{challenge:code,link:sharedLink},sync:collegeWin(),
        join:{phase:'matched',matchup:true,match:'live-1',mode:'human',score:0,rival_score:0,school:fernhill,rival:oakmere,remaining:600}},
        {chats:[direct('eli','Eli Stone')]});
    await quiz.getByRole('button',{name:'Challenge a friend'}).click();
    await expect(quiz.locator('.sq-matchup')).toBeVisible();
    await expect(quiz.getByText('Set your score, then send it.')).toBeVisible();
    // The chats open by themselves when it ends, with nobody picked.
    await expect(sheetOf(page).locator('header p')).toHaveText('Can you beat me?');
    await expect(sheetOf(page).locator('.is-selected')).toHaveCount(0);
    expect(await page.evaluate(()=>window.starts)).toEqual(['school-quiz-cpu-elo-v1']);
    await sheetOf(page).getByRole('button',{name:'Close'}).click();
    await expect(quiz.getByRole('heading',{name:/You won/})).toBeVisible();
    // Only that one game: the next ends like any other.
    await quiz.getByRole('button',{name:'Play again'}).click();
    await expect(quiz.locator('.sq-matchup')).toBeVisible();
    await expect(quiz.getByText('Set your score')).toHaveCount(0);
    await expect(quiz.getByRole('heading',{name:/You won/})).toBeVisible();
    await expect(sheetOf(page)).toHaveCount(0);
});

test('five tiles say how each answer went, and an odd list draws none',async({page},info)=>{
    const odd=[undefined,[],[18,24,null,31],[18,'<b>',null,31,29],[18,-4,null,31,29],'18243'];
    const cases=[[tiles,'4 of 5 in 10.2 seconds',['1.8s','2.4s','','3.1s','2.9s']],[[100,null,null,99,null],'2 of 5 in 19.9 seconds',['10.0s','','','9.9s','']],
        [[null,null,null,null,null],'0 of 5',['','','','','']],...odd.map(value=>[value,'4 of 5 correct',[]])];
    const quiz=await openMember(page,{rating:{rating:1200},join:cases.map(([value])=>collegeWin({tiles:value,school_counted:true,school_rank:{after:7}}))});
    const fits=()=>quiz.locator('.quiz-tiles i').evaluateAll(all=>all.every(tile=>tile.scrollWidth<=tile.clientWidth));
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('.quiz-tiles i')).toHaveText(cases[0][2]);
    // Read aloud, the line is enough.
    await expect(quiz.locator('.quiz-tiles')).toHaveAttribute('aria-hidden','true');
    await expect(quiz.locator('.quiz-tiles .no svg')).toHaveCount(1);
    for(const [colorScheme,width,height] of [['light',390,844],['dark',390,844],['light',375,620],['light',320,568]]){
        await page.emulateMedia({colorScheme});
        await page.setViewportSize({width,height});
        await expectResultActions(quiz,true);
        const boxes=await quiz.locator('.quiz-tiles i').evaluateAll(all=>all.map(tile=>{
            const {width,height,top,right}=tile.getBoundingClientRect();
            return {square:Math.abs(width-height)<1,top,right};
        }));
        expect(boxes.every(box=>box.square && box.top===boxes[0].top && box.right<width)).toBe(true);
        expect(await fits()).toBe(true);
        await page.evaluate(()=>document.fonts.ready);
        await quiz.screenshot({path:info.outputPath(`tiles-${width}-${colorScheme}.png`)});
    }
    for(const [i,[,line,shown]] of cases.entries()){
        await expect(quiz.locator('.sq-outcome>p')).toHaveText(line);
        await expect(quiz.locator('.quiz-tiles i')).toHaveText(shown);
        expect(await fits()).toBe(true);
        if(i<cases.length-1)await quiz.getByRole('button',{name:'Play again'}).click();
        // The next result may read the same, so wait for its own start.
        await expect.poll(()=>page.evaluate(()=>window.starts.length)).toBe(Math.min(i+2,cases.length));
    }
    // A challenge has the tiles instead of the line about bragging.
    const duel=collegeWin({mode:'friend',rival:null,rival_score:455,starting_rating:undefined});
    for(const [value,count] of [[tiles,0],[undefined,1]]){
        const dare=await openMember(page,{rating:{target:455},join:{...duel,tiles:value}},{challenge:code});
        await dare.getByRole('button',{name:'Play',exact:true}).click();
        await expect(dare.locator('h1')).toHaveText('You beat it!');
        await expect(dare.getByText('Challenges are for bragging.')).toHaveCount(count);
    }
});

test('a Story gets the tiles as a picture with this challenge’s link, and never a hidden school',async({page})=>{
    await page.addInitScript(()=>{
        window.sent=[];
        window.pictures=true;
        Object.defineProperty(navigator,'canShare',{value:({files})=>window.pictures && files.every(file=>file.size>1000)});
        Object.defineProperty(navigator,'share',{value:async({files,...words})=>{
            window.sent.push({...words,files:(files || []).map(file=>[file.name,file.type])});
        }});
        window.drawn=[];
        const draw=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(...args){ window.drawn.push(String(args[0])); return draw.apply(this,args); };
    });
    const text='🟩🟩⬛🟩🟩 Can you beat me?', file=['smartest-school.png','image/png'];
    const send=async(result,options,app)=>{
        const quiz=await openMember(page,{rating:{rating:1200},standing:404,scores:samDare(options.scores),join:result,share:{challenge:code,link:sharedLink}},
            {chats:[direct('eli','Eli Stone')],...options});
        await page.evaluate(()=>{ window.sent=[]; window.drawn=[]; });
        await quiz.getByRole('button',{name:options.challenge?'Play':'Play 1v1',exact:true}).click();
        await quiz.getByRole('button',{name:'Challenge a friend'}).click();
        await sheetOf(page).locator(`[data-fy-app=${app}]`).click();
        await expect.poll(()=>page.evaluate(()=>window.sent.length)).toBe(1);
        return page.evaluate(()=>({sent:window.sent[0],drawn:window.drawn}));
    };
    const counted=collegeWin({tiles,school_counted:true,school_rank:{after:7}});
    for(const app of ['snapchat','instagram','tiktok']){
        const {sent,drawn}=await send(counted,{},app);
        expect(sent).toEqual({text,url:sharedLink,files:[file]});
        expect(drawn).toEqual(expect.arrayContaining(['Can you','beat me?','1.8s','4 of 5 in 10.2 seconds','Fernhill College','validapp.lol']));
        expect(drawn.join(' ')).not.toMatch(/Oakmere|Eli|Zoe/);
    }
    expect((await send(counted,{},'more')).sent).toEqual({text,url:sharedLink,files:[]});
    // Nothing said that this school may be shown, or the answer said it may not.
    const duel=collegeWin({mode:'friend',rival:null,rival_score:455,starting_rating:undefined,tiles});
    expect((await send(collegeWin({tiles}),{},'snapchat')).drawn.join(' ')).not.toContain('Fernhill');
    expect((await send(duel,{challenge:code,scores:{hidden:true}},'snapchat')).drawn.join(' ')).not.toContain('Fernhill');
    expect((await send(duel,{challenge:code},'snapchat')).drawn).toContain('Fernhill College');
    // Without tiles there is no picture, and a browser that can't share one still gets the link.
    expect((await send(collegeWin(),{},'snapchat')).sent).toEqual({text:'Can you beat me in Smartest School?',url:sharedLink,files:[]});
    await page.addInitScript(()=>{ window.pictures=false; });
    expect((await send(counted,{},'snapchat')).sent).toEqual({text,url:sharedLink,files:[]});
});

const samDare=(more={})=>({challenge:code,link:sharedLink,score:455,seen:true,mine:false,played:false,plays:1,entries:[],
    challenger:{name:'Sam',profile_picture_url:'/quiz/trophy.svg',user_id:'sam'},...more});
for(const [title,options,scores,target] of [
    ['the maker’s own chat',{chats:[bookClub,direct('sam','Sam Ortiz')]},samDare(),'Sam'],
    ['the chat it was opened from',{chats:[direct('sam','Sam Ortiz'),bookClub],room:'chat-book'},samDare(),'Book club'],
    ['nobody without a chat',{chats:[direct('eli','Eli Stone')]},samDare(),null],
    ['nobody the server does not name',{chats:[bookClub],room:'chat-book'},samDare({challenger:{name:'Sam'}}),null],
]){
    test('a friend’s challenge can be played again with '+title,async({page})=>{
        const duel=collegeWin({mode:'friend',rival:null,rival_score:455,starting_rating:undefined});
        const quiz=await openMember(page,{scores,join:duel},{challenge:code,...options});
        await expect(quiz.locator('h1')).toHaveText('Can you beat Sam?');
        await expect(quiz.getByText('Sam will see your score.')).toBeVisible();
        expect(await calls(page)).toEqual(['/school-quiz/scores?challenge='+code+(options.room?'&room='+options.room:'')]);
        await quiz.getByRole('button',{name:'Play',exact:true}).click();
        await expect(quiz.locator('h1')).toHaveText('You beat Sam!');
        await expect(quiz.locator('.sq-panel>button,.sq-share button')).toHaveText(target?['Rematch','Challenge a friend']:['Challenge a friend','Play again']);
        if(!target)return;
        await quiz.getByRole('button',{name:'Rematch'}).click();
        await expect(quiz.locator('h1')).toHaveText(`Set your score, then send it to ${target}.`);
    });
}

test('a rematch looks through the two newest pages of chats and no further',async({page})=>{
    const many=(count,last)=>[...Array.from({length:count},(_,i)=>direct('other-'+i,'Ava Lin')),last];
    for(const [before,named,reads] of [[30,true,[0]],[70,true,[0,50]],[120,false,[0,50]]]){
        const quiz=await openMember(page,{scores:samDare(),join:collegeWin({mode:'friend',rival:null,rival_score:455,starting_rating:undefined})},
            {challenge:code,chats:many(before,direct('sam','Sam Ortiz'))});
        await expect.poll(()=>page.evaluate(()=>window.chatReads)).toEqual(reads);
        await quiz.getByRole('button',{name:'Play',exact:true}).click();
        await expect(quiz.locator('.sq-main')).toHaveText(named?'Rematch':'Challenge a friend');
        expect(await page.evaluate(()=>window.chatReads)).toEqual(reads);
    }
    // A list of players asks for the same two pages once, however many of them there are.
    const entries=['sam','eli','maya','noah'].map(id=>({name:id,user_id:id,score:400,result:'win'}));
    const quiz=await openMember(page,{results:{score:459,plays:4,wins:4,entries}},{destination:'results',challenge:code,chats:many(120,direct('sam','Sam Ortiz'))});
    await expect(quiz.locator('.sq-row')).toHaveCount(4);
    await expect.poll(()=>page.evaluate(()=>window.chatReads)).toEqual([0,50]);
    await expect(quiz.getByRole('button',{name:/^Rematch/})).toHaveCount(0);
});

test('a player the server does not name is Someone all the way through',async({page})=>{
    const question={category:'Capitals',prompt:'What’s the capital of Canada?',flags:[],options:['Toronto','Ottawa','Vancouver','Montreal']};
    const duel={match:'m',mode:'friend',school:fernhill,rival:null,rival_score:0};
    const stranger=samDare({challenger:undefined,faces:true,entries:[{score:455,tiles,me:false,maker:true}]});
    const brain=page.locator('dialog.sq .sq-scores>div:last-child .sq-avatar img');
    const clean=()=>expect(page.locator('dialog.sq')).not.toContainText(/undefined|null|Friend|Sam/);
    const quiz=await openMember(page,{scores:stranger,join:{...duel,phase:'question',index:0,remaining:10000,score:0,question},
        answer:{...collegeWin({...duel,rival_score:455,starting_rating:undefined,tiles})}},{challenge:code,chats:[bookClub,direct('sam','Sam Ortiz')]});
    await expect(quiz.locator('.sq-seen')).toHaveText('They’ll see your score.');
    await expect(quiz.locator('h1')).toHaveText('Can you beat me?');
    await expect(quiz.locator('.sq-emblem')).toBeVisible();
    await expect(quiz.locator('.sq-hero .sq-avatar')).toHaveCount(0);
    await clean();
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    await expect(quiz.locator('.sq-scores')).toContainText('Someone');
    await expect(brain).toHaveAttribute('src','/quiz/brain.svg');
    await clean();
    await quiz.getByRole('button',{name:'Ottawa'}).click();
    await expect(quiz.locator('h1')).toHaveText('You beat it!');
    await expect(quiz.locator('.sq-scores')).toHaveText(/Fernhill College\s*You\s*459 – 455\s*Someone/);
    await expect(brain).toHaveAttribute('src','/quiz/brain.svg');
    await expect(quiz.locator('.sq-panel>button,.sq-share button')).toHaveText(['Challenge a friend','Play again']);
    await clean();
    // The maker's own list, of strangers only: no Rematch, and no room kept for one.
    const entries=[{score:576,tiles,result:'loss'},{score:331,result:'win'}];
    await openMember(page,{results:{score:459,plays:2,wins:1,entries}},{destination:'results',challenge:code,chats:[bookClub]});
    await expect(quiz.locator('.sq-tally')).toHaveText(/2 played\s*1 couldn’t beat you/);
    await expect(quiz.locator('.sq-row')).toHaveText([/^\s*Someone\s*576\s*$/,/^\s*Someone\s*You won\s*331\s*$/]);
    await expect(quiz.locator('.sq-row .sq-avatar img[src="/quiz/brain.svg"]')).toHaveCount(2);
    await expect(quiz.locator('.sq-again')).toHaveCount(0);
    await clean();
});

test('a named player without a photo is an initial, and only Someone gets the brain',async({page})=>{
    await page.route('**/gone.png',route=>route.fulfill({status:404,body:''}));
    const row=(name,more={})=>({name,user_id:name.toLowerCase(),score:400,result:'win',...more});
    const quiz=await openMember(page,{results:{score:459,plays:3,wins:3,
        entries:[row('eli'),row('Zoe',{profile_picture_url:'/gone.png'}),{score:300,result:'win'}]}},{destination:'results',challenge:code});
    await expect(quiz.locator('.sq-row .sq-avatar')).toHaveText(['E','Z','']);
    await expect(quiz.locator('.sq-row .sq-avatar img')).toHaveAttribute('src','/quiz/brain.svg');
    // Nobody here has a chat with you, so the room for Rematch goes too.
    await expect(quiz.locator('.sq-again')).toHaveCount(0);
    await openMember(page,{scores:samDare({faces:true,challenger:{name:'Sam',user_id:'sam'}})},{challenge:code});
    await expect(quiz.locator('.sq-start .sq-avatar').last()).toHaveText('S');
    await expect(quiz.locator('h1')).toHaveText('Can you beat Sam?');
});

test('a result can bring its own words, and anything but one short line is left out',async({page})=>{
    await page.addInitScript(()=>{
        window.sent=[];
        Object.defineProperty(navigator,'share',{value:async payload=>{window.sent.push(payload);}});
    });
    const own={headline:'You won! 🎉',share:'🟩🟩⬛🟩🟩 Can you beat me?',button:'Challenge a friend'};
    const fits={headline:'h'.repeat(40),share:'s'.repeat(90),button:'b'.repeat(24)};
    for(const [words,shown] of [[{headline:' <b>Five</b> ',share:' Beat that ',button:'Send <i>it</i>'},{headline:'<b>Five</b>',share:'Beat that',button:'Send <i>it</i>'}],
        [fits,fits],[{headline:'h'.repeat(41),share:'s'.repeat(91),button:'b'.repeat(25)},own],
        [{headline:'One\ntwo',share:'  ',button:7},own],[{headline:null,share:['x'],button:''},own],[{button:'Dare a friend'},{...own,button:'Dare a friend'}],
        ['words',own],[null,own],[undefined,own]]){
        const quiz=await openMember(page,{rating:{rating:1200},join:collegeWin({tiles,words}),share:{challenge:code,link:sharedLink}});
        await quiz.getByRole('button',{name:'Play 1v1'}).click();
        await expect(quiz.locator('h1')).toHaveText(shown.headline);
        await expect(quiz.locator('.sq-main')).toHaveText(shown.button);
        await quiz.locator('.sq-main').click();
        await sheetOf(page).locator('[data-fy-app=more]').click();
        await expect.poll(()=>page.evaluate(()=>window.sent.at(-1)?.text)).toBe(shown.share);
    }
    // A guest's result reads the same three, and what the button does stays the same.
    await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:route.request().postDataJSON().op==='share'?{challenge:code,link:sharedLink}:
        {phase:'result',match:'m',mode:'human',result:'win',score:459,rival_score:338,correct:4,tiles,join_first:true,words:fits}}));
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.locator('h1')).toHaveText(fits.headline);
    await page.getByRole('button',{name:fits.button}).click();
    await expect.poll(()=>page.evaluate(()=>window.sent.at(-1))).toEqual({text:fits.share,url:sharedLink});
});

for(const colorScheme of ['light','dark']){
    test('a rematch is five new questions, then that friend is picked in the chats '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        const entry=(name,score,result,more={})=>({name,score,result,profile_picture_url:'/quiz/trophy.svg',...more});
        const question={category:'Capitals',prompt:'What’s the capital of Canada?',flags:[],options:['Toronto','Ottawa','Vancouver','Montreal']};
        const solo={match:'solo-1',mode:'solo',school:fernhill,rival_score:0};
        const quiz=await openMember(page,{share:{challenge:code,link:sharedLink},
            results:{score:459,plays:4,wins:2,link:sharedLink,entries:[entry('Maya',572,'loss',{user_id:'maya'}),
                entry('Zoe',480,'loss',{user_id:'zoe'}),entry('Noah',338,'win'),{score:310,result:'win'}]},
            join:{...solo,phase:'question',index:2,remaining:10000,score:231,question,rival_locked:true},
            answer:{...solo,phase:'reveal',index:2,remaining:400,score:347,points:116,rival_points:0,rival_selected:null,question,selected:1,key:1,answer:'Ottawa'},
            sync:{...solo,phase:'result',score:459,correct:4}},
            {destination:'results',challenge:code,chats:[direct('eli','Eli Stone'),direct('maya','Maya Reyes')]});
        const rows=quiz.locator('.sq-row');
        await expect(rows).toHaveCount(4);
        // Zoe has no chat with you. Noah and Someone can't be named to one.
        await expect(quiz.getByRole('button',{name:/^Rematch/})).toHaveCount(1);
        const heights=await rows.evaluateAll(all=>all.map(row=>row.getBoundingClientRect().height));
        expect(new Set(heights).size).toBe(1);
        const scores=await rows.locator('strong').evaluateAll(all=>all.map(el=>Math.round(el.getBoundingClientRect().right)));
        expect(new Set(scores).size).toBe(1);
        await expect(quiz.getByRole('button',{name:'Play again'})).toHaveCount(0);
        await page.evaluate(()=>document.fonts.ready);
        await quiz.screenshot({path:info.outputPath('yours-'+colorScheme+'.png')});
        // On the narrowest phone the whole button still fits.
        const size=page.viewportSize();
        await page.setViewportSize({width:320,height:568});
        expect(await quiz.locator('.sq-list').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
        await page.setViewportSize(size);

        await quiz.getByRole('button',{name:'Rematch Maya'}).click();
        await expect(quiz.locator('.sq-scores')).toHaveText(/You\s*VS\s*Maya/);
        await expect(quiz.locator('.sq-scores img')).toHaveCount(2);
        await expect(quiz.locator('h1')).toHaveText('Set your score, then send it to Maya.');
        await quiz.screenshot({path:info.outputPath('start-'+colorScheme+'.png')});
        await quiz.getByRole('button',{name:'Play',exact:true}).click();
        await expect(quiz.locator('.sq-total')).toHaveText('231 – ?');
        await expect(quiz.locator('.sq-scores')).toContainText('Maya');
        await expect(quiz.locator('.sq-locked')).toHaveCount(0);
        expect(await page.evaluate(()=>window.starts)).toEqual(['school-quiz-cpu-elo-v1, school-quiz-solo-v1']);
        await quiz.getByText('Ottawa').click();
        await expect(quiz.locator('.sq-award')).toHaveText('+116 pts');

        await expect(quiz.locator('h1')).toHaveText('459');
        await expect(quiz).not.toContainText(/Elo|won|lost|Draw|Rating|Unranked|bragging/);
        await expect(quiz.locator('.sq-scores')).toHaveCount(0);
        const sheet=sheetOf(page);
        await expect(sheet.locator('.fy-share-chat-name')).toHaveText(['Maya','Eli']);
        await expect(sheet.locator('.is-selected')).toHaveText('Maya');
        await expect(sheet.getByRole('button',{name:'Send',exact:true})).toBeVisible();
        await page.screenshot({path:info.outputPath('send-'+colorScheme+'.png')});
        expect(await sends(page)).toEqual([]);
        await sheet.getByRole('button',{name:'Send',exact:true}).click();
        await expect(sheet).toHaveCount(0);
        expect(await sends(page)).toEqual([['chat-maya',sharedLink]]);
    });
}

// A link that went to a group: whoever plays it sees everyone's score.
const player=(name,score,more={})=>({name,score,tiles,user_id:name.toLowerCase(),profile_picture_url:'/quiz/trophy.svg',me:false,maker:false,...more});
const me=(score,more={})=>({score,tiles,me:true,maker:false,...more});
const maker=player('Zoe',459,{maker:true});
const groupDare=(entries,more={})=>samDare({score:459,challenger:{name:'Zoe',user_id:'zoe',profile_picture_url:'/quiz/trophy.svg'},group:true,entries,...more});
const groupDuel=(score,more={})=>collegeWin({mode:'friend',rival:null,score,rival_score:459,starting_rating:undefined,tiles,...more});
const inBookClub={challenge:code,room:'chat-book',chats:[bookClub,direct('zoe','Zoe Hart')]};

test('a group link shows who played, asks before it shows your score, and ends in the list',async({page},info)=>{
    const eli=player('Eli',576), ava=player('Ava',452), someone={score:300,tiles:null,me:false,maker:false};
    const quiz=await openMember(page,{scores:[groupDare([eli,maker,ava,someone]),groupDare([eli,me(560),player('Noah',500),maker,ava,someone],{played:true,seen:false})],
        join:groupDuel(560)},inBookClub);
    await expect(quiz.locator('h1')).toHaveText('Can you beat Eli?');
    await expect(quiz.locator('.sq-faces .sq-avatar')).toHaveCount(4);
    await expect(quiz.locator('.sq-faces img').last()).toHaveAttribute('src','/quiz/brain.svg');
    await expect(quiz.locator('.sq-seen')).toHaveText('Everyone with the link will see your score.');
    await quiz.screenshot({path:info.outputPath('group-start.png')});
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    expect(await page.evaluate(()=>window.starts)).toEqual(['school-quiz-cpu-elo-v1, school-quiz-results-v1, school-quiz-scores-v1']);
    await expect(quiz.locator('h1')).toHaveText('Eli still has it');
    // Noah played meanwhile. The list is read once more, and the buttons stay where they were.
    const rows=quiz.locator('.sq-list .sq-row');
    await expect(rows).toHaveText([/Eli\s*576/,/You\s*560/,/Noah\s*500/,/Zoe\s*459/,/Ava\s*452/,/Someone\s*300/]);
    await expect(quiz.locator('.sq-row.me')).toHaveCount(1);
    await expect(quiz.locator('.sq-scores')).toHaveCount(0);
    await expect(quiz.locator('.sq-panel>button,.sq-share button')).toHaveText(['Rematch','Challenge a friend']);
    expect((await calls(page)).filter(call=>typeof call==='string' && call.includes('/scores'))).toHaveLength(2);
    for(const [width,height] of [[390,844],[375,620],[320,568]]){
        await page.setViewportSize({width,height});
        for(const name of ['Rematch','Challenge a friend'])await expect(quiz.getByRole('button',{name})).toBeInViewport({ratio:1});
        expect(await rows.evaluateAll(all=>all.every(row=>row.scrollWidth<=row.clientWidth))).toBe(true);
        await quiz.screenshot({path:info.outputPath(`group-end-${width}.png`)});
    }
    // From a group, a rematch goes back to the group.
    await quiz.getByRole('button',{name:'Rematch'}).click();
    await expect(quiz.locator('h1')).toHaveText('Set your score, then send it to Book club.');
});

for(const [title,entries,words] of [['above everyone',[me(580),player('Eli',576),maker],'You beat Eli!'],
    ['level',[player('Eli',576),me(576),maker],'Dead even'],['above someone',[me(580),{score:576,me:false},maker],'You beat it!'],
    ['below someone',[{score:576,me:false},me(500),maker],'Still standing'],['with one other',[me(500),maker],'You beat Zoe!']]){
    test('a link you already played opens its scores, '+title,async({page})=>{
        const mine=entries.find(entry=>entry.me);
        const quiz=await openMember(page,{scores:groupDare(entries,{played:true,seen:false}),best:{score:480,challenge:code,link:sharedLink}},inBookClub);
        await expect(quiz.locator('h1')).toHaveText(words);
        await expect(quiz.locator('.quiz-tiles').first().locator('i')).toHaveCount(5);
        await expect(quiz.locator('.sq-row')).toHaveCount(entries.length>2?entries.length:0);
        if(entries.length===2)await expect(quiz.locator('.sq-scores')).toHaveText(/You\s*500 – 459\s*Zoe/);
        else await expect(quiz.locator('.sq-row.me')).toHaveText(new RegExp('You\\s*'+mine.score));
        await expect(quiz.getByRole('button',{name:'Play',exact:true})).toHaveCount(0);
        // This old game has no link of its own to make, so the best one goes out. The rematch stays.
        await quiz.getByRole('button',{name:'Challenge a friend'}).click();
        await expect(sheetOf(page).locator('header p')).toHaveText('Can you beat me?');
        await sheetOf(page).getByRole('button',{name:'Close'}).click();
        await quiz.getByRole('button',{name:'Rematch'}).click();
        await expect(quiz.locator('h1')).toHaveText('Set your score, then send it to Book club.');
    });
}

test('without group scores a link says only that its maker sees yours, and a lost list keeps your game',async({page})=>{
    const named=/school-quiz-scores-v1/;
    let quiz=await openMember(page,{scores:samDare({entries:[player('Sam',455,{maker:true})]}),join:groupDuel(500,{rival_score:455})},{challenge:code});
    await expect(quiz.locator('.sq-seen')).toHaveText('Sam will see your score.');
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    await expect(quiz.locator('h1')).toHaveText('You beat Sam!');
    expect((await page.evaluate(()=>window.starts))[0]).not.toMatch(named);
    expect((await calls(page)).filter(call=>typeof call==='string' && call.includes('/scores'))).toHaveLength(1);
    // The maker can't see it, so nothing is promised or asked.
    quiz=await openMember(page,{scores:[groupDare([player('Eli',576),maker],{seen:false}),503],join:groupDuel(580)},inBookClub);
    await expect(quiz.locator('h1')).toHaveText('Can you beat Eli?');
    await expect(quiz.locator('.sq-seen')).toBeEmpty();
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    expect((await page.evaluate(()=>window.starts))[0]).not.toMatch(named);
    // The second read fails. Your game is in the list already.
    await expect(quiz.locator('h1')).toHaveText('You beat Eli!');
    await expect(quiz.locator('.sq-row')).toHaveText([/You\s*580/,/Eli\s*576/,/Zoe\s*459/]);
    // Names are only ever text.
    quiz=await openMember(page,{scores:groupDare([player('<img src=x onerror=alert(1)>',576),me(500),maker],{played:true})},inBookClub);
    await expect(quiz.locator('.sq-row').first()).toContainText('<img src=x');
    await expect(quiz.locator('h1')).toHaveText('<img src=x onerror=alert(1)> still has it');
});

test('a friend’s challenge shows both faces from start to result',async({page},info)=>{
    const question={category:'Capitals',prompt:'What’s the capital of Canada?',flags:[],options:['Toronto','Ottawa','Vancouver','Montreal']};
    const duel={match:'duel-1',mode:'friend',school:fernhill,rival:null,question,index:2};
    const answers=(more={})=>({scores:samDare({faces:true,entries:[player('Sam',455,{maker:true})],...more}),
        join:{...duel,phase:'question',remaining:10000,score:231,rival_score:114},
        // Five new questions carry no pick of the friend's.
        answer:{...duel,phase:'reveal',remaining:500,score:347,points:116,rival_score:230,rival_points:116,selected:1,key:1,answer:'Ottawa'},
        sync:groupDuel(459,{rival_score:455})});
    const quiz=await openMember(page,answers(),{challenge:code,chats:[direct('sam','Sam Ortiz')]});
    const sides=quiz.locator('.sq-scores');
    const both=async words=>{
        await expect(sides).toHaveText(words);
        await expect(sides.locator('.sq-avatar img')).toHaveCount(2);
        await expect(sides.locator('.sq-mark')).toHaveCount(0);
    };
    await both(/You\s*VS\s*Sam/);
    await expect(quiz.locator('h1')).toHaveText('Can you beat Sam?');
    await expect(quiz.locator('.sq-seen')).toHaveText('Sam will see your score.');
    await quiz.screenshot({path:info.outputPath('faces-start.png')});
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    await both(/You\s*231 – 114\s*Sam/);
    await quiz.getByText('Ottawa').click();
    await expect(sides).toHaveText(/\+116 pts\s*You\s*347 – 230\s*\+116 pts\s*Sam/);
    await expect(quiz.locator('.sq-pick')).toHaveCount(0);
    await expect(quiz.locator('h1')).toHaveText('You beat Sam!');
    await both(/You\s*459 – 455\s*Sam/);
    // Without that word the crest stands where it did, and a maker without a name has no face to show.
    let plain=await openMember(page,answers({faces:undefined}),{challenge:code});
    await expect(plain.locator('.sq-hero>.sq-avatar')).toHaveCount(1);
    await plain.getByRole('button',{name:'Play',exact:true}).click();
    await expect(plain.locator('.sq-scores .sq-mark')).toHaveCount(1);
    plain=await openMember(page,answers({challenger:undefined,entries:[{score:455,tiles,me:false,maker:true}]}),{challenge:code});
    await expect(plain.locator('h1')).toHaveText('Can you beat me?');
    await expect(plain.locator('.sq-scores')).toHaveCount(0);
    await expect(plain.locator('.sq-emblem')).toBeVisible();
});

// Your own school, where the server offers it.
const place=(name,rank,rating,more={})=>({name,rank,rating,me:false,user_id:name.toLowerCase(),profile_picture_url:'/quiz/trophy.svg',...more});
const ladder=(more={})=>({school:fernhill,rating:1216,can_play:true,entries:[place('Ava',1,1310),place('Eli',2,1288),place('Maya',3,1216,{me:true}),place('Noah',4,1204),place('Sam',5,1190)],...more});
const lastGame=(more={})=>({match:'class-1',mode:'classmate',school:fernhill,rival:fernhill,starting_rating:1216,rival_rating:1204,
    player:{name:'Maya',profile_picture_url:null},opponent:{name:'Noah',profile_picture_url:'/quiz/trophy.svg'},...more});
const mySchool=(more={})=>({standing:404,rating:{rating:1216,my_school:'open'},school:ladder(),...more});
const boards=async page=>(await calls(page)).filter(call=>String(call).includes('rankings')).length;

for(const colorScheme of ['light','dark'])test('home plays other schools, or a classmate’s last game '+colorScheme,async({page},info)=>{
    await page.emulateMedia({colorScheme});
    const quiz=await openMember(page,mySchool({join:[lastGame({phase:'matched',matchup:true,score:0,rival_score:0,remaining:700}),
        lastGame({phase:'waiting',remaining:10000})],
        sync:lastGame({phase:'result',score:459,rival_score:338,correct:4,tiles,result:'win',rating:1230,change:14,rival_rating:undefined})}),{school:'Fernhill College'});
    const middle=quiz.locator('.sq-hero');
    await expect(quiz.locator('.sq-choice button')).toHaveText(['Other schools','My school']);
    await expect(quiz.locator('.sq-choice [aria-pressed=true]')).toHaveText('Other schools');
    await expect(middle).toHaveText(/Fernhill College\s*VS\s*\?\s*Rival\s*Which school is the smartest\?\s*Your Elo 1216/);
    await expect(quiz).not.toContainText(/Represent your school|last game/);
    const play=quiz.getByRole('button',{name:'Play 1v1'}), mine=quiz.getByRole('button',{name:'My school'});
    for(const [width,height] of [[390,844],[375,620]]){
        await page.setViewportSize({width,height});
        const before=await play.boundingBox();
        await quiz.screenshot({path:info.outputPath(`other-schools-${width}-${colorScheme}.png`)});
        await mine.click();
        await expect(mine).toBeFocused();
        // The place above you and the one below.
        await expect(quiz.locator('.sq-ladder .sq-row')).toHaveText([/#2\s*Eli\s*1288/,/#3\s*You\s*1216/,/#4\s*Noah\s*1204/]);
        await expect(quiz.getByText('Classmates can play your last game.')).toBeVisible();
        await expect(quiz.getByRole('button',{name:'Rankings'})).toBeInViewport({ratio:1});
        expect((await play.boundingBox()).y).toBe(before.y);
        await quiz.screenshot({path:info.outputPath(`my-school-${width}-${colorScheme}.png`)});
        if(width>375)await quiz.getByRole('button',{name:'Other schools'}).click();
    }
    // One read, however often you change sides.
    expect(await boards(page)).toBe(1);
    await play.click();
    await expect(quiz.locator('.sq-matchup')).toHaveText(/You\s*1216 Elo\s*VS\s*Noah\s*1204 Elo/);
    await expect(quiz.locator('.sq-matchup .sq-avatar img')).toHaveCount(2);
    await expect(quiz.getByText('Noah’s last game')).toBeVisible();
    await quiz.screenshot({path:info.outputPath(`last-game-${colorScheme}.png`)});
    await expect(quiz.locator('h1')).toHaveText('You won! 🎉');
    await expect(quiz.locator('.sq-scores')).toHaveText(/You\s*459 – 338\s*Noah/);
    await expect(quiz.locator('.sq-change')).toContainText('+14 Elo');
    await expect(quiz.locator('.sq-move')).toHaveCount(0);
    await quiz.getByRole('button',{name:'Play again'}).click();
    const words='school-quiz-cpu-elo-v1, school-quiz-classmate-v1, school-quiz-open-v1';
    await expect.poll(()=>page.evaluate(()=>window.starts)).toEqual([words,words]);
});

test('only what the server and the player said goes along with a game',async({page})=>{
    const ended=collegeWin({school_counted:false}), plain='school-quiz-cpu-elo-v1', open=plain+', school-quiz-open-v1';
    const start=async(quiz,name='Play 1v1')=>{
        await quiz.getByRole('button',{name,exact:true}).click();
        await expect(quiz.locator('.sq-outcome')).toBeVisible();
        return page.evaluate(()=>window.starts);
    };
    const quick=(more={},options={})=>openMember(page,mySchool({join:ended,...more}),{school:'Fernhill College',...options});
    // Other schools without a look at your own: as always.
    let quiz=await quick();
    await expect(quiz.locator('.sq-choice')).toBeVisible();
    expect(await start(quiz)).toEqual([plain]);
    // They read the line, then chose the others.
    quiz=await quick();
    await quiz.getByRole('button',{name:'My school'}).click();
    await expect(quiz.locator('.sq-ladder')).toBeVisible();
    await quiz.getByRole('button',{name:'Other schools'}).click();
    await expect(quiz.locator('.sq-current')).toHaveText('Your Elo 1216');
    expect(await start(quiz)).toEqual([open]);
    // Nobody's game to play: a challenge is the big button, and the game that sets its score is a normal one.
    quiz=await quick({school:ladder({can_play:undefined}),best:404});
    await quiz.getByRole('button',{name:'My school'}).click();
    await expect(quiz.locator('.sq-ladder')).toBeVisible();
    await expect(quiz.locator('.sq-offers button')).toHaveText(['Challenge a friend','Rankings']);
    await expect(quiz.locator('.sq-offers .sq-main')).toHaveText('Challenge a friend');
    expect(await start(quiz,'Challenge a friend')).toEqual([open]);
    // Locked: no board to read, no promise and no game.
    quiz=await quick({rating:{rating:1216,my_school:'locked'}});
    await quiz.getByRole('button',{name:'My school'}).click();
    await expect(quiz.locator('.sq-hero')).toHaveText(/Classmates\s*Unlock Classmates to see your school’s players\./);
    await expect(quiz.locator('.sq-offers button')).toHaveText(['Challenge a friend','Rankings']);
    await expect(quiz).not.toContainText('Classmates can play');
    expect(await boards(page)).toBe(0);
    await quiz.getByRole('button',{name:'Other schools'}).click();
    expect(await start(quiz)).toEqual([plain]);
    // Locked meanwhile, and the board says so.
    quiz=await quick({school:ladder({locked:true,can_play:undefined,entries:[]})});
    await quiz.getByRole('button',{name:'My school'}).click();
    await expect(quiz.locator('.sq-hero h2')).toHaveText('Classmates');
    await quiz.getByRole('button',{name:'Other schools'}).click();
    expect(await start(quiz)).toEqual([plain]);
});

test('your own school waits for its board, can ask again, and keeps names as text',async({page})=>{
    const evil='<img src=x onerror=alert(1)>';
    let quiz=await openMember(page,mySchool({school:['wait',ladder({weekly:true,school:{id:4,name:evil},entries:[place(evil,1,480),place('Maya',2,459,{me:true})]})],
        schoolLater:500}),{school:evil});
    await expect(quiz.locator('.sq-matchup')).toContainText(evil);
    await quiz.getByRole('button',{name:'My school'}).click();
    await expect(quiz.getByText('Loading…')).toBeVisible();
    await expect(quiz.getByRole('button',{name:'Play 1v1'})).toBeDisabled();
    await page.evaluate(()=>window.release());
    await expect(quiz.getByText('Couldn’t connect.')).toBeVisible();
    await expect(quiz.locator('.sq-offers .sq-main')).toHaveText('Challenge a friend');
    await quiz.getByRole('button',{name:'Try again'}).click();
    await expect(quiz.locator('.sq-ladder')).toHaveText(/Points\s*#1\s*<img src=x onerror=alert\(1\)>\s*480\s*#2\s*You\s*459/);
    await expect(quiz.getByRole('button',{name:'Play 1v1'})).toBeEnabled();
    // Home was left and opened again while the board was on its way.
    quiz=await openMember(page,mySchool({school:'wait',schoolLater:ladder(),join:{phase:'waiting',match:'live-1',remaining:10000},cancel:{phase:'cancelled'}}),{school:'Fernhill College'});
    await quiz.getByRole('button',{name:'My school'}).click();
    await quiz.getByRole('button',{name:'Other schools'}).click();
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await quiz.getByRole('button',{name:'Cancel'}).click();
    await quiz.getByRole('button',{name:'My school'}).click();
    await expect(quiz.getByText('Loading…')).toBeVisible();
    await page.evaluate(()=>window.release());
    await expect(quiz.locator('.sq-ladder .sq-row')).toHaveCount(3);
    expect(await boards(page)).toBe(1);
    // The weekly line and a played challenge stay on the other side.
    quiz=await openMember(page,mySchool({standing:weeklyStanding({school:fernhill,rank:7,my_school:'open',challenge:{id:code,plays:3}})}));
    await expect(quiz.locator('.sq-current')).toHaveText('Fernhill College is #7 this week');
    await quiz.getByRole('button',{name:'My school'}).click();
    await expect(quiz.locator('.sq-ladder')).toBeVisible();
    await quiz.getByRole('button',{name:'Other schools'}).click();
    await expect(quiz.locator('.sq-current')).toHaveText('Fernhill College is #7 this week');
    await expect(quiz.getByRole('button',{name:'3 played your challenge'})).toBeVisible();
    // An answer that only tells of a played challenge leaves the rest to the rating.
    quiz=await openMember(page,mySchool({standing:{school:fernhill,you:{hidden:true},challenge:{id:code,plays:1}}}));
    await expect(quiz.locator('.sq-choice')).toBeVisible();
    await expect(quiz.locator('.sq-current')).toHaveText('Your Elo 1216');
    await expect(quiz.getByRole('button',{name:'Someone played your challenge'})).toBeVisible();
    // The same answer with the rest in it needs no second question.
    quiz=await openMember(page,mySchool({rating:{rating:1},standing:{school:fernhill,you:{hidden:true,private:false},rating:1233,
        my_school:'open',challenge:{id:code,plays:1}}}));
    await expect(quiz.locator('.sq-current')).toHaveText('Your Elo 1233');
    await expect(quiz.locator('.sq-choice')).toBeVisible();
});

test('without that word home is as it was, and a second visit opens as it will stay',async({page})=>{
    for(const my_school of [undefined,'soon']){
        const quiz=await openMember(page,mySchool({rating:{rating:1216,my_school}}),{school:'Fernhill College'});
        await expect(quiz.locator('.sq-current')).toHaveText('Your Elo 1216');
        await expect(quiz.locator('.sq-choice')).toHaveCount(0);
        await expect(quiz.locator('.sq-emblem')).toBeVisible();
        await expect(quiz.locator('.sq-pitch')).toHaveText('Represent your school in Trivia!');
    }
    // No answer yet: the middle keeps out of sight, and Play works.
    const quiz=await openMember(page,{standing:'wait',standingLater:404,rating:{rating:1216,my_school:'open'},school:ladder()},{school:'Fernhill College'});
    await expect(quiz.locator('.sq-hero')).toHaveClass(/sq-wait/);
    await expect(quiz.getByRole('button',{name:'Play 1v1'})).toBeEnabled();
    await page.evaluate(()=>window.release());
    await expect(quiz.locator('.sq-choice')).toBeVisible();
    await expect(quiz.locator('.sq-hero')).not.toHaveClass(/sq-wait/);
    const again=async id=>page.evaluate(async id=>{
        // It leaves the page with its close event, a moment after close().
        const before=document.querySelector('dialog.sq'), left=new Promise(done=>before.addEventListener('close',done));
        before.close();
        await left;
        const {openQuiz}=await import('/app/school-quiz.js');
        openQuiz({profile(){},api:{user:{id},request:()=>new Promise(()=>{})}});
    },id);
    await again('me');
    await expect(quiz.locator('.sq-choice')).toBeVisible();
    await expect(quiz.locator('.sq-matchup')).toContainText('Fernhill College');
    await expect(quiz.locator('.sq-hero')).not.toHaveClass(/sq-wait/);
    // Nothing of it is there for the next member.
    await again('other');
    await expect(quiz.locator('.sq-choice')).toHaveCount(0);
    await expect(quiz).not.toContainText('Fernhill College');
});

test('your challenge shows tiles where it has them, and rows of one height',async({page})=>{
    const entries=[{...player('Eli',576),result:'loss'},{...player('Maya',300,{tiles:null}),result:'win'},{score:200,tiles,result:'win'},{score:100,result:'win'}];
    const quiz=await openMember(page,{results:{score:459,plays:4,wins:3,entries}},{destination:'results',challenge:code});
    await expect(quiz.locator('.sq-row')).toHaveText([/^\s*Eli\s*576/,/Maya\s*You won\s*300/,/^\s*Someone\s*200/,/Someone\s*You won\s*100/]);
    await expect(quiz.locator('.sq-row .quiz-tiles')).toHaveCount(2);
    const heights=await quiz.locator('.sq-row').evaluateAll(all=>all.map(row=>row.getBoundingClientRect().height));
    expect(Math.max(...heights)-Math.min(...heights)).toBeLessThan(1);
});

test('your own link opens its scores, and a start that fails stays a rematch',async({page})=>{
    const results={score:459,plays:1,wins:1,entries:[{name:'Maya',user_id:'maya',score:338,result:'win'}]};
    const quiz=await openMember(page,{scores:samDare({mine:true}),results,join:[503,503,{phase:'result',match:'solo-1',mode:'solo',score:480,rival_score:0,correct:4}],
        share:{challenge:code,link:sharedLink}},{challenge:code,chats:[direct('maya','Maya Reyes')]});
    await expect(quiz.locator('header')).toContainText('Your challenge');
    await quiz.getByRole('button',{name:'Rematch Maya'}).click();
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    // A practice round can't be sent, so it is never offered here.
    await expect(quiz.getByText('Live games are full.')).toBeVisible();
    await quiz.getByRole('button',{name:'Try again'}).click();
    await expect(sheetOf(page).locator('.is-selected')).toHaveText('Maya');
    expect(await page.evaluate(()=>window.starts)).toEqual(Array(3).fill('school-quiz-cpu-elo-v1, school-quiz-solo-v1'));
});

test('a result alert opens the list on launch and inside the running app',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=results&c='+code);
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        window.asked=[];
        DemoAPI.prototype.request=async path=>{
            window.asked.push(path);
            if(!path.startsWith('/school-quiz/results'))throw Error(path);
            return {score:480,plays:1,wins:1,entries:[{name:'Sam',score:391,result:'win'}]};
        };
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    await expect(quiz.locator('.sq-row')).toContainText('Sam');
    await expect(page).not.toHaveURL(/quiz=|c=f301/);
    await quiz.getByRole('button',{name:'Close'}).click();
    await expect(quiz).toHaveCount(0);
    await page.evaluate(code=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',
        {data:{type:'VALID_NOTIFICATION_CLICK',url:'/app/?quiz=results&c='+code}})),code);
    await expect(quiz.locator('.sq-row')).toContainText('Sam');
    await expect(page).not.toHaveURL(/quiz=/);
    expect(await page.evaluate(()=>window.asked.filter(path=>path.includes('results')))).toEqual(Array(2).fill('/school-quiz/results?challenge='+code));
    // It waits while a match is being found, starting or on the clock.
    for(const live of ['<button data-action="cancel">Cancel</button>','<div class="sq-matchup"></div>','<div class="sq-clock"></div>']){
        await quiz.evaluate((el,live)=>{el.innerHTML=live;},live);
        await page.evaluate(code=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',
            {data:{type:'VALID_NOTIFICATION_CLICK',url:'/app/?quiz=results&c='+code}})),code);
        await page.waitForTimeout(300);
        await expect(quiz.locator('.sq-row')).toHaveCount(0);
    }
});

test('weekly boards show open spots, the five that count and only your own row when locked',async({page})=>{
    const people=['Sam','Riley','Me','Jordan','Avery','Drew','Casey'].map((name,i)=>({user_id:'u'+i,name,rating:500-i,elo:1200,rank:i+1,me:i===2,counts:i<5}));
    const base={weekly:true,school:lincoln,level:'high',rating:1216,best:480,ends_in:302400,last:3,locked:false,share_standings:true};
    const quiz=await openMember(page,{school:[{...base,entries:people},{...base,locked:true,entries:people.slice(2,3)},{...base,entries:[]}],
        nearby:{...base,entries:[{id:2,name:'Roosevelt High',rating:1492,rank:6,me:false,seats:2},{...lincoln,rating:1480,rank:7,me:true,seats:0}]},
        state:{...base,ends_in:86399,last:null,entries:[]}},{destination:'rankings'});
    await expect(quiz.locator('.sq-board-place')).toHaveText('You’re #3 this week');
    await expect(quiz.locator('.sq-board-home')).toContainText('Rating 1216');
    await expect(quiz.locator('.sq-list')).toHaveText(/Avery\s*496\s*Top 5 count\s*#6\s*D\s*Drew/);
    await expect(quiz.locator('.sq-five')).toHaveCount(1);
    await quiz.getByText('Within 50 mi',{exact:true}).click();
    await expect(quiz.locator('.sq-board-place')).toHaveText('#7 this weekLast week #3');
    await expect(quiz.locator('.sq-row').first()).toContainText('2 spots open');
    await expect(quiz.locator('.sq-row.me')).not.toContainText('open');
    await expect(quiz.locator('.sq-week')).toContainText('New week in 3 days');
    await expect(quiz.locator('[aria-pressed=true]')).toBeFocused();
    await expect(quiz).not.toContainText('Elo');
    await quiz.getByText('State',{exact:true}).click();
    await expect(quiz.locator('.sq-board-empty')).toContainText('Take the first spot');
    await expect(quiz.locator('.sq-week')).toHaveText('New week tonight');
    await expect(quiz.locator('[data-action=rank-share]')).toHaveCount(0);
    await quiz.getByText('My school',{exact:true}).click();
    await expect(quiz.locator('.sq-row')).toHaveCount(1);
    await expect(quiz.getByText('Unlock Classmates to see your school’s players.')).toBeVisible();
    await quiz.getByRole('button',{name:'Share my rank'}).click();
    await expect(quiz.locator('.sq-story img')).toHaveAttribute('alt','I’m #3 at Lincoln High · 498 points this week');
});

test('a slow rank picture never replaces a new match',async({page})=>{
    let hold;
    const quiz=await openMember(page,{school:{school:lincoln,rating:1200,entries:[{me:true,name:'Self',rank:1,rating:1200}]},
        join:{phase:'question',match:'test',mode:'human',remaining:9900,index:0,score:0,rival_score:0,
            question:{category:'Math',prompt:'2 + 2?',options:['2','3','4','5'],flags:[]}}},{destination:'rankings'});
    // The tap loads quiz/rank-story.js, which has another name once packaged. The app may load a file of its own just then.
    await page.route('**/*.js',async route=>{
        if((await (await route.fetch()).text()).includes('toBlob'))hold=route;
        else await route.continue();
    });
    await quiz.getByText('Share my rank').click();
    await expect.poll(()=>!!hold).toBe(true);
    await quiz.getByText('Play 1v1').click();
    const loaded=page.waitForResponse(hold.request().url());
    await hold.continue();
    expect(await (await loaded).text()).toContain('toBlob');
    await expect(quiz.getByText('2 + 2?')).toBeFocused();
    await page.waitForTimeout(300);
    await expect(quiz.getByText('2 + 2?')).toBeVisible();
});

test('a full live server becomes one labelled practice round that never leaves the browser',async({page})=>{
    const events=await countCalls(page), bodies=[];
    await page.route('**/quiz/instant.json',route=>route.fulfill({json:oneDeck}));
    await page.route('**/api/v1/school-quiz/guest',route=>{
        bodies.push(route.request().postDataJSON());
        return route.fulfill({status:429,headers:{'Retry-After':'1'},json:{}});
    });
    await visitGuest(page);
    await page.clock.install();
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.getByText('Lots of players. Retrying…')).toBeVisible();
    await page.clock.runFor(1500);
    await expect(page.getByText('Live games are full.')).toBeVisible();
    await expect(page.getByText('Play a quick practice round.')).toBeVisible();
    await expect(page.locator('header')).toContainText('Practice round');
    expect(bodies).toEqual([{op:'join'},{op:'join'}]);
    await page.getByRole('button',{name:'Play',exact:true}).click();
    await expect(page.locator('.sq-matchup')).toContainText('Computer');
    await page.clock.runFor(1100);
    for(let i=0;i<5;i++){
        await expect(page.locator('h2')).toHaveText('Practice '+(i+1)+'?');
        await expect(page.locator('header')).toContainText('Practice round');
        await page.locator('[data-pick="0"]').click();
        await page.clock.runFor(400);
        if(i<4){
            await expect(page.locator('.right .sq-pick')).toHaveText('You');
            await expect(page.locator('.wrong,.sq-pick').last()).toHaveText('Rival');
            await expect(page.locator('[role=status]')).toContainText('100 base + ');
        }else {
            await expect(page.locator('[role=status]')).toHaveText('Answer locked');
            await page.clock.runFor(9000);
        }
        await page.clock.runFor(1900);
    }
    await expect(page.locator('h1')).toHaveText('You won! 🎉');
    await expect(page.locator('main')).not.toContainText(/your school|Elo|Unranked/);
    await expect(page.locator('.sq-main')).toHaveText('Try a live game');
    await expect(page.locator('[data-action=share],[data-action=copy],[data-action=rep]')).toHaveCount(0);
    expect(bodies).toHaveLength(2);
    await page.getByRole('button',{name:'Practice again'}).click();
    await expect(page.locator('.sq-matchup')).toBeVisible();
    await page.getByRole('button',{name:'Close'}).click();
    await expect(page.locator('h1')).toHaveText('Which school is the smartest?');
    await expect.poll(()=>events.map(event=>event.event)).toEqual(['open','practice_start','practice_finish','practice_start']);
});

test('a member’s practice says it is not for their school',async({page})=>{
    await page.route('**/quiz/instant.json',route=>route.fulfill({json:oneDeck}));
    const quiz=await openMember(page,{rating:{rating:1200},join:503,retryAfter:60});
    await page.clock.install();
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await page.clock.runFor(3000);
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    await page.clock.runFor(1100);
    for(let i=0;i<5;i++){
        await expect(quiz.locator('h2')).toHaveText('Practice '+(i+1)+'?');
        await page.clock.runFor(13000);
    }
    await expect(quiz.getByText('Practice doesn’t count for your school.')).toBeVisible();
});

for(const [name,answer,joins,words] of [['503',{status:503,json:{}},2,'Live games are full.'],['the minute limit',{status:429,headers:{'Retry-After':'60'},json:{}},1,'Live games are full.'],
    ['no connection','abort',2,'Couldn’t connect.']]){
    test('a start refused by '+name+' offers practice',async({page})=>{
        let count=0;
        await page.route('**/quiz/instant.json',route=>route.fulfill({json:oneDeck}));
        await page.route('**/api/v1/school-quiz/guest',route=>{
            count++;
            return answer==='abort'?route.abort():route.fulfill(answer);
        });
        await visitGuest(page);
        await page.getByRole('button',{name:'Play 1v1'}).click();
        await expect(page.getByRole('heading',{name:words})).toBeVisible();
        await expect(page.getByRole('button',{name:'Play',exact:true})).toBeVisible();
        expect(count).toBe(joins);
    });
}

test('without a practice file a full start still offers another try',async({page})=>{
    await page.route('**/quiz/instant.json',route=>route.fulfill({status:404,body:''}));
    const quiz=await openMember(page,{rating:{rating:1200},join:429,retryAfter:60});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.getByText('Try again in a minute.')).toBeVisible();
    await expect(quiz.getByRole('button',{name:'Try again'})).toBeVisible();
});

test('a busy challenge waits for its own questions and never becomes practice',async({page})=>{
    let practice=0;
    await page.route('**/quiz/{instant.json,practice.js}',route=>{practice++;return route.abort();});
    const quiz=await openMember(page,{rating:{target:480},join:503},{challenge:code});
    await page.clock.install();
    await quiz.getByRole('button',{name:'Play',exact:true}).click();
    await expect(quiz.getByText('Lots of players. Retrying…')).toBeVisible();
    await page.clock.runFor(8000);
    await expect(quiz.getByText('Live games are full.')).toBeVisible();
    await quiz.getByRole('button',{name:'Try again'}).click();
    await expect(quiz.getByText('Lots of players. Retrying…')).toBeVisible();
    expect((await calls(page)).filter(call=>call.op==='join')).toEqual(Array(4).fill({op:'join',challenge:code}));
    expect(practice).toBe(0);
});

test('a member without a school is told once, with a way out',async({page})=>{
    const quiz=await openMember(page,{standing:403,join:403});
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.getByRole('heading',{name:'Join a school to play'})).toBeVisible();
    await quiz.locator('.sq-main').click();
    await expect(quiz).toHaveCount(0);
});

test('the last seconds change color and each reveal is felt once',async({page})=>{
    await page.addInitScript(()=>{
        window.felt=[];
        Object.defineProperty(navigator,'vibrate',{value:pattern=>{window.felt.push(pattern);return true;}});
    });
    const round={match:'m',mode:'human',index:0,score:0,rival_score:0,question:{category:'Math',prompt:'2 + 2?',options:['2','3','4','5'],flags:[]}};
    let right=true;
    await page.route('**/api/v1/school-quiz/guest',route=>{
        const {op,choice}=route.request().postDataJSON();
        if(op!=='answer')return route.fulfill({json:{...round,index:right?0:1,phase:'question',remaining:right?3400:10000}});
        const answer={...round,index:right?0:1,phase:'reveal',remaining:600,selected:choice,key:2,answer:'4',points:right?103:0};
        right=false;
        return route.fulfill({json:answer});
    });
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    const bar=page.locator('progress');
    await expect(bar).not.toHaveClass(/low/);
    await expect(bar).toHaveClass(/low/);
    await expect(bar).toHaveCSS('animation-name','sq-hurry');
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(bar).toHaveCSS('animation-name','none');
    await page.locator('[data-pick="2"]').click();
    await expect(page.locator('.right')).toBeVisible();
    await expect(bar).not.toHaveClass(/low/);
    await page.locator('[data-pick="0"]:enabled').click();
    await expect(page.locator('.wrong')).toBeVisible();
    expect(await page.evaluate(()=>window.felt)).toEqual([25,[30,50,30]]);
});

test('names from the server stay text everywhere',async({page})=>{
    const name='<img src=x onerror=window.hacked=1>';
    const evil={id:1,name};
    const quiz=await openMember(page,{standing:weeklyStanding({school:evil,seats:0,next:{name,points:3}}),join:liveResult({school:evil}),
        nearby:{weekly:true,school:evil,rating:1,ends_in:1,entries:[{...evil,rank:1,rating:9,me:true}]}});
    await expect(quiz.locator('.sq-current')).toContainText(name);
    await quiz.getByRole('button',{name:'Play 1v1'}).click();
    await expect(quiz.locator('.sq-rank-lines')).toContainText('3 points behind '+name);
    await quiz.locator('.sq-rank-open').click();
    await expect(quiz.locator('.sq-row')).toContainText(name);
    expect(await page.evaluate(()=>[window.hacked,document.querySelectorAll('.sq img[src=x]').length])).toEqual([undefined,0]);
});

test('an account made after the game is counted once, with its link',async({page})=>{
    const events=await countCalls(page);
    await visitGuest(page);
    await page.evaluate(async()=>{
        const {claimGuestElo}=await import('/app/school-quiz.js');
        const api={user:{id:'new'},request:async()=>({claimed:true})};
        sessionStorage.setItem('valid:quiz-claim',JSON.stringify({key:'a'.repeat(64),link:true}));
        await claimGuestElo(api,true);
        await claimGuestElo(api);
    });
    await expect.poll(()=>events.filter(event=>event.event==='account')).toEqual([{event:'account',surface:'web',link:true}]);
});
