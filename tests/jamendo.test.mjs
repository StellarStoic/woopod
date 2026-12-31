import test from "node:test";
import assert from "node:assert/strict";
import {handleApi} from "../server/api.mjs";
const endpoint = "https://woopod.com/api/v1/jamendo/tracks?";
const env = {JAMENDO_CLIENT_ID: "fixture-id"};
const call = (q, fetchImpl, init, config=env) => handleApi(new Request(endpoint+q,init), {env:config,fetchImpl});
const sample = {id:"42", name:"Title", artist_name:"Artist", audio:"private", audiodownload:"private",duration:"120",image:"https://elsewhere.invalid/a"};
const success = results => Response.json({headers:{status:"success"},results});
test("Jamendo search only forwards allowlisted parameters and returns credited metadata",async()=>{
    let target;
    const r=await call("q=folk%20%26%20rock&client_id=bad&url=bad",async u=>{target=new URL(u);return success([sample,{id:"../"}]);});
    assert.equal(target.origin+target.pathname,"https://api.jamendo.com/v3.0/tracks/");
    assert.equal(target.searchParams.get("search"),"folk & rock");
    assert.equal(target.searchParams.get("client_id"),env.JAMENDO_CLIENT_ID);
    assert.equal(target.searchParams.has("url"),false);
    assert.equal(r.headers.get("cache-control"),"no-store");
    assert.deepEqual(await r.json(),{tracks:[{id:"42",title:"Title",artist:"Artist",seconds:120,image:"",url:"https://www.jamendo.com/track/42"}],next:null});
});
test("Jamendo weekly and pagination",async()=>{
    let target;
    const response=await call("view=week&offset=25",async u=>{target=new URL(u);return success(Array(25).fill(sample));});
    assert.equal(target.searchParams.get("order"),"popularity_week");
    assert.equal((await response.json()).next,50);
});
test("Jamendo rejects bad inputs and missing credentials without contacting provider",async()=>{
    let calls=0;
    for(const [q,init,status,config] of [["",{},400],["q=https://example.com",{},400],["q=pop&offset=-1",{},400],["q=pop",{method:"POST"},405],["q=pop",{headers:{origin:"https://example.com"}},403],["q=pop",{},503,{}]]) {
        assert.equal((await call(q,()=>calls++,init,config)).status,status);
    }
    assert.equal(calls,0);
});
test("Jamendo suppresses provider and transport diagnostics",async()=>{
    for (const fn of [()=>Response.json({headers:{status:"failed",error_message:"fixture-id"}}),()=>{throw Error("fixture-id");},()=>new Response("x".repeat(512001))]) {
        const r=await call("q=pop",fn);
        assert.equal(r.status,502);
        assert.doesNotMatch(await r.text(),/fixture-id/);
    }
});
test("Jamendo normalizes cover URLs, falls back to album art and rejects unsafe artwork",async()=>{
    const cover="https://usercontent.jamendo.com?type=album&id=42&width=150";
    const canonical=cover.replace("com?","com/?");
    const rows=[{...sample,image:cover},{...sample,album_image:cover},
        {...sample,image:"https://cdn.imgjam.com/cover.jpg"},
        ...["https://usercontent.jamendo.com.evil.test/a","https://user@usercontent.jamendo.com/a",
            "https://usercontent.jamendo.com:8080/a",cover+"&client_id=anything",cover+"&test=fixture-id",
            "http://usercontent.jamendo.com/a","bad"].map(image=>({...sample,image}))];
    const r=await call("q=folk",()=>success(rows));
    assert.deepEqual((await r.json()).tracks.map(t=>t.image),
        [canonical,canonical,"https://cdn.imgjam.com/cover.jpg","","","","","","",""]);
});
test("Jamendo passes a licensed provider stream, never the download field", async () => {
    const track={...sample,license_ccurl:"http://creativecommons.org/licenses/by-sa/3.0/",
        audio:"https://prod-1.storage.jamendo.com/?trackid=42&format=mp32&from=app-devsite"};
    const rows=[track,{...track,license_ccurl:null}, {...track, audio:"", audiodownload:track.audio},
        ...["https://example.test/",track.audio.replace("42","43"),track.audio.replace("https:","http:"),
            track.audio+"&client_id=bad",track.audio+"&trackid=43",track.audio.replace("app-devsite","fixture-id")
        ].map(audio=>({...track,audio}))];
    let calls=0;
    const r=await call("q=folk",async u=>{calls++;return success(rows);});
    const {tracks}=await r.json();
    assert.equal(calls,1);
    assert.equal(tracks[0].stream, track.audio);
    assert.equal(tracks[0].license, "https://creativecommons.org/licenses/by-sa/3.0/");
    assert.ok(tracks.slice(1).every(row=>!row.stream && !row.license));
});
test("Jamendo preserves distinct CC licenses even on link-only results",async()=>{
    const cc="https://creativecommons.org/licenses/by/4.0/";
    const row={...sample, artist_id:"721", album_name:"First", releasedate:"2025-06-11",license_ccurl:cc,
        licenses:[cc,"http://creativecommons.org/licenses/by-sa/3.0/","https://example.org/",{commercial:true}]};
    const r=await call("q=folk",()=>success([row]));
    const [t]=(await r.json()).tracks;
    assert.deepEqual(t.licenses,[cc,"https://creativecommons.org/licenses/by-sa/3.0/"]);
    assert.equal(t.artistId,"721");
    assert.equal(t.album,"First");
    assert.equal(t.released,"2025-06-11");
    assert.equal(t.stream,undefined);
});
test("Jamendo artist lookup uses only the requested ID and returns a safe public website",async()=>{
    const artist=(id, website)=>handleApi(new Request(endpoint.replace("tracks?", "artist?id=")+id),{env,fetchImpl:async url=>{
        const target=new URL(url);
        assert.equal(target.pathname,"/v3.0/artists/");
        assert.equal(target.searchParams.get("id"),id);
        return success([{id:"721",website}]);
    }});
    assert.equal((await artist("0","")).status,400);
    assert.equal((await artist("17","")).status,404);
    assert.deepEqual(await (await artist("721","https://ko-fi.com/example")).json(),{id:"721",website:"https://ko-fi.com/example"});
    for(const url of ["https://127.0.0.1/","http://example.org","https://user@example.com","javascript:void(0)","https://example.com/?client_id=bad"])
        assert.equal((await (await artist("721",url)).json()).website,"");
});
test("Jamendo favourite IDs are bounded and unrelated results are discarded", async () => {
    const response = await call("ids=42,51", async u => {
        const params = new URL(u).searchParams;
        assert.equal(params.get("id"), "42 51");
        assert.equal(params.has("search"), false);
        return success([sample,{...sample,id:"34"}]);
    });
    const data = await response.json();
    assert.deepEqual(data.tracks.map(t=>t.id),["42"]);
    assert.equal(data.next,null);
    for(const q of ["ids=", "ids=1&ids=2", "ids=2&q=pop", "ids=3&offset=2", "ids=4&view=week", "ids=x", "ids="+Array(26).fill("1").join(",")]) {
        assert.equal((await call(q,()=>assert.fail())).status,400);
    }
});
