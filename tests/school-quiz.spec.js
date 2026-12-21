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
        const round={match:'ticket',index:0,mode:'bot',score:0,rival_score:0,remaining:10000,selected:null,
            question:{category:'Math',prompt:'What’s 15% of 80?',options:['8','10','12','16'],flags:[]}};
        if(body.op==='join')return route.fulfill({json:{...round,phase:'question'}});
        if(body.op==='answer')return route.fulfill({json:{...round,phase:'reveal',remaining:700,score:116,points:116,key:2,answer:'12',selected:2}});
        return route.fulfill({json:{...round,phase:'result',score:500,rival_score:320,correct:5,change:0,rating:1200}});
    });
    await page.route('**/highschools/search?*',route=>route.fulfill({json:{schools:[school]}}));
    const open=await page.goto('/quiz/');
    expect(open.status()).toBe(200);
    await page.getByRole('button',{name:'Play 1v1'}).click();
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
            question:{category:'Science',prompt:'Which planet has the most prominent rings?',flags:[],options:['Venus','Earth','Saturn','Mars']}
        }}));
        await page.goto('/quiz/');
        await page.getByText('Play 1v1').click();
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
        await expect(page.locator('dialog.sq')).toContainText('West High · Bot');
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
    await page.getByText('Play 1v1').click();
    await expect(page.getByText('You won')).toBeVisible();
    await expect(page.getByText('Faster by 37 ms on correct answers')).toBeVisible();
});
