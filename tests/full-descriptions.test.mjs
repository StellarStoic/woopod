import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clipEndpoint,showEndpoint} from '../server/api.mjs';
import {mapShow,mapEpisode} from '../server/podcastindex.mjs';
const long='<p>'+ 'Živjo &amp; hello '.repeat(1000)+'END-MARKER</p><ul><li>Full details</li></ul>';
const feed=`<rss><channel><title>Show</title><description><![CDATA[${long}]]></description><item><title>Episode</title><guid>ep</guid><description>Short summary</description><content:encoded><![CDATA[${long}]]></content:encoded><enclosure url="https://cdn.example.com/audio.mp3"/></item></channel></rss>`;
const fetchImpl=async()=>({body:feed,finalUrl:'https://example.com/feed'});
test('show and episode retain the full formatted description',async()=>{
 const query=new URLSearchParams({f:'https://example.com/feed',eg:'ep'});
 const episode=await (await clipEndpoint(query,{fetchImpl})).json();
 assert.ok(episode.summary.includes('END-MARKER'));assert.equal(episode.descriptionHtml,long);
 const show=await (await showEndpoint(query,{fetchImpl})).json();
 assert.ok(show.description.includes('END-MARKER'));assert.equal(show.descriptionHtml,long);assert.equal(show.episodes[0].descriptionHtml,long);
});
test('Podcast Index mapping retains full provider description',()=>{
 assert.equal(mapShow({title:'Show',url:'https://example.com/feed',description:long}).description,long);
 assert.equal(mapEpisode({title:'Episode',enclosureUrl:'https://example.com/audio.mp3',description:long}).description,long);
});
