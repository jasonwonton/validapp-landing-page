import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const release=JSON.parse(readFileSync('tests/fixtures/weekly-game/release.json'));
const school={id:1,name:'East High'};
test.use({serviceWorkers:'block',viewport:{width:390,height:844}});

test('guest starts without sign-in, answers once, sees scores and enters Valid after play',async({page})=>{
    const requests=[];
    await page.route('**/api/v1/school-quiz/guest',route=>{
        const req=route.request();
        expect(req.headers()['x-quiz-guest']).toMatch(/^[a-f0-9]{64}$/);
        const body=req.postDataJSON();
        requests.push(body);
        const round={player:{name:'Hidden',profile_picture_url:'/private.png'},opponent:{name:'Secret',gender:'female',grade:10},rival:{name:'Pine Crest High'},match:'ticket',index:0,mode:'bot',score:0,rival_score:0,remaining:10000,selected:null,
            question:{category:'Math',prompt:'What’s 15% of 80?',options:['8','10','12','16'],flags:[]}};
        if(body.op==='join')return route.fulfill({json:{...round,phase:'question'}});
        if(body.op==='answer')return route.fulfill({json:{...round,phase:'reveal',remaining:700,score:116,points:116,key:2,answer:'12',selected:2}});
        return route.fulfill({json:{...round,phase:'result',score:500,rival_score:320,correct:5,change:0,rating:1200}});
    });
    await page.route('**/highschools/search?*',route=>route.fulfill({json:{schools:[school]}}));
    const open=await page.goto('/quiz/');
    expect(open.status()).toBe(200);
    await page.getByRole('button',{name:'Play 1v1'}).click();
    await expect(page.locator('.sq-scores')).toContainText('Girl · 10th');
    await expect(page.locator('.sq-scores')).toContainText('Simulated match');
    await expect(page.locator('.sq-scores')).not.toContainText(/Secret|Hidden|bot|CPU/i);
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
    await page.getByText('See rankings in Valid').click();
    await page.getByRole('searchbox').fill('East');
    await page.getByRole('button',{name:/East High/}).click();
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
    await expect(page.locator('.sq-row small').first()).toHaveText('1 game');
    await expect(page.getByText('See rankings in Valid')).toHaveCount(0);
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
        await page.goto('/quiz/');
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
        await tiles.last().scrollIntoViewIfNeeded();
        await expect(tiles.last()).toBeInViewport({ratio:0.9});
        await tiles.first().click();
        await page.locator('.sq-main').click();
        await expect(page.locator('dialog.sq')).toContainText('West High');
        await expect(page.locator('.sq-scores')).toContainText('Simulated match');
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
    await page.goto('/quiz/');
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
                    player,opponent,school:home,rival:{name:'West High',logo:'/quiz/trophy.svg'}
                };
                if(!path.endsWith('window=all'))throw Error(path);
                const local=path.includes('scope=school');
                return {school:home,rating:1220,entries:[
                    {...(local?opponent:home),rank:1,rating:1290,games:60,user_id:'id-a',accuracy:79},
                    {...(local?player:{name:'West High'}),rank:2,rating:1220,games:40,me:true,accuracy:74},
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
            await expect(quiz.locator('.sq-row .sq-avatar, button.sq-row')).toHaveCount(0);
            await expect(quiz.locator('.sq-tabs')).toHaveCount(1);
        }
        await quiz.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await expect(quiz.locator('.sq-scores .sq-avatar')).toHaveCount(0);
        await expect(quiz.locator('.sq-scores .sq-mark img')).toHaveCount(2);
        await expect(quiz.locator('.sq-scores')).toContainText('Non-binary · 12th');
        await expect(quiz.locator('.sq-scores')).toContainText('Boy · 9th');
        await expect(quiz.locator('.sq-scores')).not.toContainText(/Sam|Jordan|Simulated/);
        await quiz.screenshot({path:info.outputPath('duel-'+colorScheme+'.png')});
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
                const match={match:'classmates',mode:'human',school,rival:school,score:0,rival_score:0};
                if(JSON.parse(options.body).op==='join')return {...match,
                    phase:'question',index:0,remaining:10000,
                    player:{name:'Sam',profile_picture_url:'/quiz/brain.svg'},
                    opponent:{name:'Jordan',profile_picture_url:'/quiz/trophy.svg'},
                    question:{category:'Math',prompt:'What’s 15% of 80?',flags:[],options:['8','10','12','16']}
                };
                return {...match,phase:'result',score:120,correct:1,rating:1216,change:16};
            };
        });
        await page.getByRole('button',{name:/^sign in$/i}).click();
        const quiz=page.locator('dialog.sq');
        await quiz.getByRole('button',{name:'Play 1v1',exact:true}).click();
        const scores=quiz.locator('.sq-scores');
        await expect(scores.locator('.sq-avatar img')).toHaveCount(2);
        await expect(scores).toContainText('Jordan');
        await expect(scores).toContainText('Sam');
        await expect(scores).not.toContainText('East High');
        await page.evaluate(()=>document.fonts.ready);
        await quiz.screenshot({path:info.outputPath('classmates-'+colorScheme+'.png')});
        await quiz.getByText('12',{exact:true}).click();
        await expect(quiz).toContainText('Elo 1216 (+16)');
        await expect(scores.locator('.sq-avatar img')).toHaveCount(0);
        await expect(scores).not.toContainText(/Jordan|Sam/);
    });
}

for (const colorScheme of ['light','dark']) {
    test('one second matchup, private lock and both picks '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.clock.install({time:new Date('2026-12-21T20:00:00Z')});
        await page.goto('/quiz/');
        await page.clock.pauseAt(new Date('2026-12-21T20:00:30Z'));
        const calls=[];
        await page.route('**/api/v1/school-quiz/guest',route=>{
            const {op,choice}=route.request().postDataJSON();
            calls.push(op);
            const base={match:'demo',mode:'human',score:0,rival_score:0};
            const question={category:'Math',prompt:'What’s 15% of 80?',options:['8','10','12','16'],flags:[]};
            if(op==='join')return route.fulfill({json:{...base,phase:'matched',matchup:true,remaining:1000}});
            if(op==='status')return route.fulfill({json:{index:0,rival_locked:true}});
            if(op==='answer')return route.fulfill({json:{...base,phase:'reveal',index:0,remaining:1800,
                question,key:2,answer:'12',selected:choice,points:115,score:115,rival_selected:colorScheme==='dark'?2:0}});
            return route.fulfill({json:{...base,phase:'question',question,index:0,remaining:10000,rival_locked:false}});
        });
        await page.getByRole('button',{name:'Play 1v1',exact:true}).click();
        await expect(page.locator('.sq-matchup')).toContainText('VS');
        await expect(page.locator('.sq-grid, .sq-time')).toHaveCount(0);
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('intro-'+colorScheme+'.png')});
        await page.clock.runFor(990);
        expect(calls).toEqual(['join']);
        await page.clock.runFor(40);
        await expect(page.locator('.sq-time')).toHaveText('0:10');
        await page.clock.runFor(1600);
        await expect(page.getByLabel('Rival answered')).toBeVisible();
        await expect(page.locator('.sq-pick, .right')).toHaveCount(0);
        await expect(page.locator('.sq-grid button:enabled')).toHaveCount(4);
        await page.clock.runFor(2000);
        expect(calls).toEqual(['join','sync','status']);
        await page.locator('.sq-grid button').nth(2).click();
        await expect(page.locator('.right .sq-pick')).toHaveText(colorScheme==='dark'?'Both':'You');
        if(colorScheme==='light')await expect(page.locator('.sq-grid button').first().locator('.sq-pick')).toHaveText('Rival');
        else await expect(page.locator('.sq-pick')).toHaveCount(1);
        await page.screenshot({path:info.outputPath('reveal-'+colorScheme+'.png')});
    });
}

for (const colorScheme of ['light','dark']) {
    test('home explains representing your school '+colorScheme,async({page},info)=>{
        await page.emulateMedia({colorScheme});
        await page.goto('/quiz/');
        await expect(page.locator('h1')).toHaveText('Which school is the smartest?');
        await expect(page.locator('.sq-pitch')).toContainText('in Valid');
        await expect(page.locator('.sq-main')).toBeInViewport();
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:info.outputPath('guest-home-'+colorScheme+'.png')});
        await page.goto('/app/?demo=1&signin=1');
        await page.evaluate(async release=>{
            const {DemoAPI}=await import('/app/demo-api.js');
            DemoAPI.prototype.getWeeklyGame=async()=>({release,discovery_required:false,
                school_quiz:{position:1,badge:'NEW',icon:'brain',featured:true}});
            DemoAPI.prototype.getWeeklyGameLeaderboard=async()=>({entries:[]});
        },release);
        await page.getByRole('button',{name:/^sign in$/i}).click();
        await page.locator('#weeklyGameRoot .weekly-game-tile').first().click();
        const quiz=page.locator('dialog.sq');
        await expect(quiz.locator('.sq-pitch')).toHaveText('Rep your school in 1v1 trivia. Beat rivals to climb the rankings.');
        await expect(quiz.locator('.sq-main')).toBeInViewport();
        await page.evaluate(()=>document.fonts.ready);
        await quiz.screenshot({path:info.outputPath('home-'+colorScheme+'.png')});
    });
}
