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
    await expect(page.getByText('Future matches can raise your school’s rank.')).toBeVisible();
    expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('valid:quiz-school')))).toEqual({id:1,name:'East High'});
    await expect(page.getByRole('link',{name:'Open Valid'})).toHaveAttribute('href',/\/app\/\?.*quiz=rankings/);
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
                if(!path.endsWith('average=true&window=all'))throw Error(path);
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
        for(const name of ['Challenge a friend','Copy link']){
            await expect(quiz.getByRole('button',{name,exact:true})).toBeInViewport({ratio:1});
        }
        await quiz.screenshot({path:info.outputPath('compact-result-'+colorScheme+'.png')});
        await quiz.locator('.sq-move').click();
        await expect(quiz.locator('[aria-pressed=true]')).toHaveText('Within 50 mi');
        await quiz.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await quiz.getByRole('button',{name:'Rankings',exact:true}).click();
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
        await expect(quiz.locator('.sq-main')).toHaveText('Play again');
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
        await expect(page.locator('.sq-elo')).toHaveText(['1200 Elo','1385 Elo']);
        await expect(page.locator('.sq-grid, .sq-time')).toHaveCount(0);
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('intro-'+colorScheme+'.png')});
        await page.clock.runFor(990);
        expect(calls).toEqual(['join']);
        await page.clock.runFor(40);
        await expect(page.locator('.sq-time')).toHaveText('0:10');
        await page.clock.runFor(1600);
        await expect(page.getByLabel('Rival answered')).toBeVisible();
        await expect(page.locator('.sq-elo')).toHaveText(['1200 Elo','1385 Elo']);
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
        await expect(page.locator('.sq-elo')).toHaveText(['1200 Elo','1385 Elo']);
        await expect(page.locator('.sq-change')).toHaveCount(0);
        await page.screenshot({path:info.outputPath('reveal-'+colorScheme+'.png')});
    });
}

for (const colorScheme of ['light','dark']) {
    test('home explains representing your school '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.route('**/api/v1/school-quiz/guest',route=>{
            expect(route.request().postDataJSON()).toEqual({op:'rating'});
            return route.fulfill({json:{rating:1200}});
        });
        await visitGuest(page);
        await expect(page.locator('h1')).toHaveText('Which school is the smartest?');
        await expect(page.locator('.sq-pitch')).toHaveText('Represent your school in Trivia!');
        await expect(page.locator('.sq-main')).toBeInViewport();
        await expect(page.locator('.sq-current')).toHaveText('Guest Elo 1200');
        expect(await page.evaluate(()=>localStorage.getItem('valid:quiz-guest'))).toBeNull();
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
            expect(await page.evaluate(()=>window.sent)).toEqual([{text:'I got 542 in Smartest School 🧠 Think you can beat me?',url}]);
            await expect(page.getByRole('status')).toBeEmpty();
        }
        await page.goto(url);
        await expect(page.getByRole('heading',{name:'Beat my score'})).toBeVisible();
        await page.getByRole('button',{name:'Play challenge'}).click();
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
    test('guest Elo result '+outcome,async({page},info)=>{
        await page.emulateMedia({colorScheme:outcome==='win'?'dark':'light'});
        await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:{
            phase:'result',mode:'human',score:450,rival_score:{win:448,loss:471,draw:450}[outcome],
            correct:4,result:outcome,change,starting_rating:1200,rating:1200+change
        }}));
        await visitGuest(page);
        await page.getByRole('button',{name:'Play 1v1'}).click();
        await expect(page.locator('.sq-change strong')).toHaveText(label);
        await expect(page.locator('.sq-change small')).toHaveText('1200 → '+(1200+change));
        await expect(page.locator('.sq-scores .sq-elo')).toHaveCount(0);
        await expect(page.locator('.sq-main')).toHaveText('Rep my school');
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('elo-'+outcome+'.png')});
    });
}


test('home rating cannot delay play or replace a matchup',async({page})=>{
    const guest='b'.repeat(64);
    await page.addInitScript(key=>localStorage.setItem('valid:quiz-guest',key),guest);
    let pending;
    const started=new Promise(resolve=>{pending=resolve;});
    await page.route('**/api/v1/school-quiz/guest',route=>{
        const reading=route.request().postDataJSON().op==='rating';
        expect(route.request().headers()['x-quiz-guest']).toBe(reading?guest:'c'.repeat(64));
        if(reading)return pending(route);
        return route.fulfill({json:{phase:'matched',match:'live',mode:'human',matchup:true,
            starting_rating:1248,rival_rating:1278,remaining:10000,score:0,rival_score:0}});
    });
    await visitGuest(page);
    const rating=await started;
    await page.evaluate(()=>localStorage.setItem('valid:quiz-guest','c'.repeat(64)));
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.locator('.sq-elo')).toHaveText(['1248 Elo','1278 Elo']);
    await rating.fulfill({json:{rating:1200}});
    await expect(page.locator('.sq-current')).toHaveCount(0);
    await expect(page.locator('.sq-elo')).toHaveText(['1248 Elo','1278 Elo']);
});

test('friend challenge skips the personal rating lookup',async({page})=>{
    const calls=[];
    await page.route('**/api/v1/school-quiz/guest',route=>{
        calls.push(route.request().postDataJSON().op);
        return route.fulfill({json:{phase:'result',mode:'friend',score:0,rival_score:5,correct:0}});
    });
    await page.goto('/quiz/?c=f301ddc1-f58c-4869-937b-42db879f3321');
    await expect(page.locator('.sq-current')).toHaveCount(0);
    await page.getByRole('button',{name:'Play challenge'}).click();
    await expect(page.getByText(/Unranked/)).toBeVisible();
    expect(calls).toEqual(['join']);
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
    await page.getByRole('button',{name:'Play challenge'}).click();
    const busy=page.getByText('Lots of players. Retrying…');
    await expect(busy).toBeVisible({timeout:2500});
    await page.clock.fastForward(2500);
    await expect.poll(()=>joins.length).toBe(2);
    await expect(busy).toBeVisible();
    await page.getByRole('button',{name:'Cancel'}).click();
    await page.clock.fastForward(12000);
    await expect(page.getByRole('button',{name:'Play challenge'})).toBeVisible();
    expect(joins).toEqual([{op:'join',challenge},{op:'join',challenge}]);
});

test('a long network limit does not start a retry loop',async({page})=>{
    let joins=0;
    await page.route('**/api/v1/school-quiz/guest',route=>{
        if(route.request().postDataJSON().op==='join')joins++;
        return route.fulfill({status:429,headers:{'Retry-After':'60'},json:{}});
    });
    await visitGuest(page);
    await page.clock.install();
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.getByText('Try again in a minute.')).toBeVisible({timeout:2500});
    await page.clock.fastForward(66000);
    expect(joins).toBe(1);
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
        await expect(page.locator('.sq-elo')).toHaveText(['1200 Elo']);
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
    let rated=true, features;
    await page.route('**/api/v1/school-quiz/guest',route=>{
        features=route.request().headers()['x-easter-egg-features'];
        return route.fulfill({json:{phase:'result',mode:'bot',match:'finished',correct:4,score:450,rival_score:337,
            rival:{name:'West High'},opponent:{gender:'female',grade:10},
            rating:rated?1216:1200,change:rated?16:0,...(rated?{starting_rating:1200,can_transfer:true}:{})}});
    });
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.locator('.sq-change strong')).toHaveText('+16 Elo');
    await expectResultActions(page.locator('main'), false);
    expect(features).toBe('school-quiz-cpu-elo-v1');
    await expect(page.locator('main')).not.toContainText(/Simulated match|CPU|Unranked|Girl|10th/);
    await expect(page.locator('.sq-move')).toHaveCount(0);
    await page.screenshot({path:info.outputPath('cpu-result-dark.png')});
    rated=false;
    await page.getByRole('button',{name:'Play again'}).click();
    await expect(page.getByText(/Unranked/)).toBeVisible();
    await expect(page.locator('.sq-change')).toHaveCount(0);
});


async function expectResultActions(quiz, member) {
    const replay=quiz.getByRole('button',{name:'Play again',exact:true});
    const peer=quiz.getByRole('button',{name:member?'Rankings':'Rep my school',exact:true});
    const share=quiz.getByRole('button',{name:'Challenge a friend',exact:true});
    if(!member)await expect(quiz.getByRole('button',{name:'Rankings',exact:true})).toHaveCount(0);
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
        expect(height).toBeGreaterThanOrEqual(52);
        await expect(button).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    }
}

test('fallback matchup shows school, Rival and rating without a student identity',async({page},info)=>{
    await page.route('**/api/v1/school-quiz/guest',route=>route.fulfill({json:{
        phase:'matched',match:'demo',mode:'bot',matchup:true,remaining:10000,starting_rating:1270,
        bot_level:1200,rival:{name:'West High'},opponent:{name:'Sam',gender:'male',grade:11}
    }}));
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    const cards=page.locator('.sq-matchup');
    await expect(cards).toContainText('West High');
    await expect(cards).toContainText('Rival');
    await expect(cards).not.toContainText(/CPU|Sam|Boy|11th|simulated/i);
    await expect(cards.locator('.sq-elo')).toHaveText(['1270 Elo','1200 Elo']);
    await page.screenshot({path:info.outputPath('rival-intro.png')});
});

for(const seconds of [1,60]) {
    test('member start respects the '+seconds+' second API wait',async({page})=>{
        await page.goto('/app/?demo=1&signin=1');
        await page.clock.install();
        await page.evaluate(async seconds=>{
            const {openQuiz}=await import('/app/school-quiz.js');
            const {APIError}=await import('/app/api.js');
            window.joinAttempts=0;
            openQuiz({api:{request:async(path,{body})=>{
                if(JSON.parse(body).op==='rating')return {rating:1200};
                window.joinAttempts++;
                throw new APIError('Busy',429,null,seconds);
            }}});
        },seconds);
        const quiz=page.locator('dialog.sq');
        await quiz.getByRole('button',{name:'Play 1v1'}).click();
        if(seconds===1){
            await expect(quiz.getByText('Lots of players. Retrying…')).toBeVisible({timeout:1800});
            await page.clock.runFor(7000);
            await expect(quiz.getByText('All matches are full.')).toBeVisible();
        }else{
            await expect(quiz.getByText('Try again in a minute.')).toBeVisible({timeout:1800});
            await page.clock.fastForward(66000);
        }
        expect(await page.evaluate(()=>window.joinAttempts)).toBe(seconds===1?3:1);
    });
}

test('Story uses only the current visible standings and refreshes classmates before rendering',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        window.fresh=false;
        window.drawn=[];
        const draw=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(...args){
            window.drawn.push(String(args[0]));
            return draw.apply(this,args);
        };
        DemoAPI.prototype.request=async path=>{
            const local=path.includes('scope=school');
            return {school:{name:'East High'},rating:1218,minimum_players:1,locked:false,share_standings:true,
                entries:(local?['Hidden','Maya','Jordan','Private','Avery','Drew','Other']:
                ['Hidden','North High','West High','East High','Hill Prep','Lakeside','Other'])
                .map((name,i)=>({name:local&&i===1?window.fresh?'Maya Lastname':'Stale':name,rank:i+1,rating:1221-i,
                    me:i===3,user_id:'never-export',profile_picture_url:null}))};
        };
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    await expect(quiz.getByText('Stale')).toBeVisible();
    await page.evaluate(()=>{window.fresh=true;});
    for(const tab of ['My school','Within 50 mi','State']){
        if(tab!=='My school')await quiz.getByText(tab,{exact:true}).click();
        await page.evaluate(()=>{window.drawn=[];});
        await quiz.getByRole('button',{name:tab==='My school'?'Share my rank':'Share school rank'}).click();
        await expect(quiz.locator('.sq-story img')).toBeVisible();
        const drawn=await page.evaluate(()=>window.drawn);
        expect(drawn).toEqual(expect.arrayContaining(tab==='My school'?
            ['Maya','Jordan','Me','Avery','Drew']:['North High','West High','East High','Hill Prep','Lakeside']));
        expect(drawn.join(' ')).not.toMatch(/Hidden|Other|Private|Stale|Lastname|never-export/);
        expect(drawn).toContain('1218');
        expect(drawn).toContain(tab==='My school'?'Elo':'Average Elo');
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

test('a pending Story must not dismiss a new match when the app backgrounds',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        let opened=false;
        DemoAPI.prototype.request=async path=>{
            if(path.includes('rankings')){
                if(opened)await new Promise(resolve=>{window.finishShare=resolve;});
                opened=true;
                return {school:{name:'East High'},rating:1200,locked:false,share_standings:true,
                    entries:[{me:true,name:'Player',rank:1,rating:1200}]};
            }
            return {phase:'question',match:'test',mode:'human',remaining:9900,index:0,score:0,rival_score:0,
                    question:{category:'Math',prompt:'2 + 2?',options:['2','3','4','5'],flags:[]}};
        };
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    await quiz.getByText('Share my rank').click();
    await quiz.getByText('Play 1v1').click();
    await expect(quiz.getByText('2 + 2?')).toBeVisible();
    await page.evaluate(()=>{
        window.finishShare();
        Object.defineProperty(document,'hidden',{value:true,configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(quiz.getByText('2 + 2?')).toBeVisible({timeout:1000});
});

test('a rank preview cannot switch to another school with the same name',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        let reads=0;
        DemoAPI.prototype.request=async()=>({
            school:{id:++reads===1?1:2,name:'East High'},rating:1234,locked:false,share_standings:true,
            entries:[{me:true,name:'Self',rank:1,rating:1234},{me:false,name:'Maya',rank:2,rating:1200}]
        });
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    await quiz.getByText('Share my rank').click();
    await expect(quiz.locator('.sq-story img, [data-action=rank-share]:enabled')).toHaveCount(1);
    await expect(quiz.locator('.sq-story img')).toHaveCount(0,{timeout:1000});
    await expect(quiz.getByText('Share my rank')).toBeEnabled();
});

test('rank export honors disabled sharing and a fresh classmates lock',async({page})=>{
    await page.goto('/app/?demo=1&signin=1&quiz=rankings');
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        window.locked=false;
        DemoAPI.prototype.request=async()=>({
            school:{id:1,name:'East High'},rating:1234,locked:window.locked,share_standings:false,
            entries:window.locked?[]:[{me:true,name:'Self',rank:1,rating:1234},{me:false,name:'Maya',rank:2,rating:1200}]
        });
    });
    await page.getByRole('button',{name:/^sign in$/i}).click();
    const quiz=page.locator('dialog.sq');
    await quiz.getByText('Share my rank').click();
    await expect(quiz.locator('.sq-story img')).toHaveAttribute('alt','I’m #1 at East High · 1234 Elo');
    await quiz.getByText('Back to rankings').click();
    await expect(quiz.getByText('Maya')).toBeVisible();
    await page.evaluate(()=>{window.locked=true;});
    await quiz.getByText('Share my rank').click();
    await expect(quiz.getByText('Unlock Classmates to see your school’s players.')).toBeVisible();
    await expect(quiz.locator('.sq-story img')).toHaveCount(0);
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

async function guestResult(page,app_links) {
    await page.route('**/school-quiz/guest',route=>route.fulfill({json:
        route.request().postDataJSON().op==='rating'?{rating:1245,app_links}:
        {phase:'result',mode:'bot',match:'ticket',score:500,rival_score:320,correct:5,change:10,starting_rating:1245,rating:1255,app_links}}));
    await visitGuest(page);
    await page.getByRole('button',{name:'Play 1v1'}).click();
}

test.describe('Android',()=>{
    test.use({userAgent:'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Mobile Safari/537.36'});
    test('Rep my school keeps school lookup and signup on web',async({page})=>{
        await guestResult(page,true);
        await page.getByRole('button',{name:'Rep my school'}).click();
        await expect(page.getByRole('searchbox')).toBeVisible();
        await expect(page.getByRole('link',{name:'Open Valid'})).toHaveAttribute('href','/app/?signup=1&quiz=rankings');
    });
});

test.describe('iPhone Universal Links',()=>{
    test.use({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'});
    const button='https://api.validappcdn.com/api/v1/school-quiz/open';
    const code='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    test('a Safari challenge can open in Valid before playing and the browser return never loops',async({page})=>{
        await page.route('**/school-quiz/guest',route=>route.fulfill({json:{
            rating:1245,app_links:true,challenger:{name:'Hidden',profile_picture_url:'/private.png'}
        }}));
        await page.goto('/quiz/?c='+code,{waitUntil:'commit'});
        await expect(page.getByRole('link',{name:'Open Valid'})).toHaveAttribute('href',button+'?c='+code);
        await expect(page.getByText('Beat my score')).toBeVisible();
        await expect(page.locator('img[src*="private.png"]')).toHaveCount(0);
        await page.goto('/quiz/index.html?web=1&c='+code,{waitUntil:'commit'});
        await expect(page.getByText('Beat my score')).toBeVisible();
        await expect(page.getByRole('link',{name:'Open Valid'})).toHaveCount(0);
    });

    test('Rep my school keeps school lookup when app links are off',async({page})=>{
        await guestResult(page,false);
        await page.getByRole('button',{name:'Rep my school'}).click();
        await expect(page.getByRole('searchbox')).toBeVisible();
    });

    test('Rep my school opens rankings in one tap, with a one-time return for signed-out signup',async({page,context})=>{
        await guestResult(page,true);
        await page.evaluate(school=>sessionStorage.setItem('valid:quiz-school',JSON.stringify(school)),school);
        const open=page.getByRole('link',{name:'Rep my school'});
        await expect(open).toHaveAttribute('href',button+'-rankings');
        await open.evaluate(a=>a.addEventListener('click',event=>event.preventDefault()));
        await open.click();
        const url=new URL(await open.getAttribute('href'));
        expect(url.hash).toMatch(/^#[a-f0-9-]{36}$/);
        expect(url.search).toBe('');
        const returned=await context.newPage();
        await returned.goto('/app/?signup=1&quiz=rankings'+url.hash);
        await expect.poll(()=>returned.evaluate(()=>location.hash)).toBe('');
        expect(await returned.evaluate(()=>sessionStorage.getItem('valid:quiz-school'))).toBeNull();
        expect(await returned.evaluate(()=>JSON.parse(sessionStorage.getItem('valid:quiz-claim')).key===localStorage.getItem('valid:quiz-guest'))).toBeTruthy();
        expect(await page.evaluate(()=>sessionStorage.getItem('valid:quiz-school'))).toBeNull();
        expect(await returned.evaluate(()=>localStorage.getItem('valid:quiz-return'))).toBeNull();
        await returned.close();
    });
});

test('Valid chat opens a challenge inside the signed-in game and returns to the conversation',async({page,context})=>{
    await page.goto('/app/?demo=1&signin=1');
    await page.getByRole('button',{name:/^sign in$/i}).click();
    await page.getByRole('button',{name:'Chats',exact:true}).click();
    await page.getByRole('button',{name:/Noah Williams/}).click();
    const code='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const url='https://validapp.lol/quiz/?c='+code;
    await page.locator('.chat-composer textarea').fill('Beat me '+url);
    await page.getByRole('button',{name:'Send message',exact:true}).click();
    await page.evaluate(async()=>{
        const {DemoAPI}=await import('/app/demo-api.js');
        const original=DemoAPI.prototype.request;
        DemoAPI.prototype.request=async function(path,options) {
            if(path!=='/school-quiz/play')return original.call(this,path,options);
            const action=JSON.parse(options.body);
            if (action.op==='rating') {
                window.quizPreview=action;
                return {rating:1288,challenger:{name:'Maya',profile_picture_url:'/quiz/brain.svg',
                    ...(window.hideCreatorRating ? {} : {rating:1364})}};
            }
            window.quizJoin=action;
            return {phase:'result',mode:'friend',match:'ticket',score:410,rival_score:320,correct:4};
        };
    });
    const game=page.getByRole('dialog',{name:'Smartest School'});
    await page.getByRole('link',{name:url}).click();
    await expect(game.getByText('Beat Maya’s score')).toBeVisible();
    await expect(game.locator('.sq-current')).toHaveText('Your Elo 1288 · Maya’s Elo 1364');
    await expect(game.locator('.sq-hero .sq-avatar img')).toHaveAttribute('src',/brain.svg/);
    expect(await page.evaluate(()=>window.quizPreview)).toEqual({op:'rating',challenge:code});
    expect(await page.evaluate(()=>window.quizJoin)).toBeUndefined();
    await game.getByRole('button',{name:'Play challenge'}).click();
    await expect.poll(()=>page.evaluate(()=>window.quizJoin)).toEqual({op:'join',challenge:code});
    await game.getByRole('button',{name:'Close'}).click();
    await expect(page.locator('.chat-room-title strong')).toHaveText('Noah Williams');
    await page.evaluate(()=>{ window.hideCreatorRating=true; });
    await page.getByRole('link',{name:url}).click();
    await expect(game.getByText('Beat Maya’s score')).toBeVisible();
    await expect(game.locator('.sq-current')).toHaveText('Your Elo 1288');
    await game.getByRole('button',{name:'Close'}).click();
    await page.locator('.chat-composer textarea').fill('validapp.lol/quiz');
    await page.getByRole('button',{name:'Send message',exact:true}).click();
    await page.getByRole('link',{name:'validapp.lol/quiz',exact:true}).click();
    await expect(game.getByText('Which school is the smartest?')).toBeVisible();
    expect(context.pages()).toHaveLength(1);
});
