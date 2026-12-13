import test from "node:test";
import assert from "node:assert/strict";
import { imageReader } from "../lib/vision.mjs";
import { photoReviews } from "../lib/photo-reviews.mjs";
import { localStore } from "../lib/store.mjs";

const photo = "data:image/jpeg;base64," + Buffer.from([255,216,255,...Array(30).fill(0)]).toString("base64");
const response = attributes => Response.json({
  candidates: [{content:{parts:[{thought:true,text:"ignore"},{text:JSON.stringify({attributes})}]}}],
});

test("simultaneous photo previews share work but retain independent session receipts", async () => {
  const store = localStore();
  let calls = 0;
  const reviews = photoReviews(store, imageReader({apiKey:"fixture", request:async()=>{
    calls++;
    return response([" Canvas ", "CANVAS", "blue", null, "   ", "---", "123"]);
  }}));
  const [first, second] = await Promise.all([reviews.preview("a",{photo}),reviews.preview("a",{photo})]);
  assert.equal(calls,1);
  assert.notEqual(first.receipt,second.receipt);
  assert.equal(store.snapshot().photoLimits.a.count,1);
  assert.deepEqual(first.attributes,["canvas","blue"]);
  first.attributes.push("red");
  assert.deepEqual(second.attributes,["canvas","blue"]);
  await assert.rejects(reviews.forReport("b",{photoReceipt:first.receipt}),{status:400});
  for (const preview of [first,second])
    assert.deepEqual((await reviews.forReport("a",{photoReceipt:preview.receipt})).attributes,["canvas","blue"]);
});

test("provider failure never caches a palette, retries can recover and logs omit provider text", async t => {
  const warnings = t.mock.method(console,"warn",()=>{});
  let calls = 0;
  const analyze = imageReader({apiKey:"fixture",request:async()=>{
    switch (++calls) {
      case 1: throw new DOMException("private text","TimeoutError");
      case 2: return Response.json({candidates:[{content:{parts:[{text:"bad json"}]}}]});
      case 3: return response(null);
      case 4: return response(["  ","--"]);
      default: return response(["black"]);
    }
  }});
  const results = await Promise.all(["blue","green"].map(color=>analyze(photo,color)));
  assert.deepEqual(results.map(result=>result.attributes),[["blue"],["green"]]);
  for (let i=0;i<3;i++) assert.deepEqual((await analyze(photo,"pink")).attributes,["pink"]);
  assert.deepEqual((await analyze(photo,"red")).attributes,["black"]);
  assert.deepEqual(warnings.mock.calls.map(call=>call.arguments[1].category),
    ["timeout","unreadable_response","invalid_attributes","empty_attributes"]);
  assert.doesNotMatch(JSON.stringify(warnings.mock.calls),/private text|bad json/);
});

test("quota refusal cannot cancel a different session's simultaneous preview",async()=>{
  const analyze=imageReader({apiKey:"fixture",request:async()=>response(["blue"])});
  const denied=analyze(photo,"pink",async()=>{throw new Error("quota");},"a");
  const allowed=analyze(photo,"red",async()=>true,"b");
  await assert.rejects(denied,/quota/);
  assert.deepEqual((await allowed).attributes,["blue"]);
});
