import test from "node:test";
import assert from "node:assert/strict";
import { createApi, uncertainResponse } from "../public/api.js";

test("desk revalidation sends the right page and preserves the prior object on 304", async () => {
  const api = createApi(()=>"matches:2", async (path,options)=>{
    assert.equal(path,"/api/desk");
    assert.equal(options.headers["X-Foundry-Page"],"matches:2");
    if (options.headers["If-None-Match"] === '"version"') return new Response(null,{status:304});
    return Response.json({matches:[]},{headers:{ETag:'"version"'}});
  });
  const first = await api("desk");
  assert.equal(await api("desk",undefined,first),first);
});

test("unexpected write responses leave a retryable error without displaying raw proxy output",async()=>{
  for (const response of [new Response("<html>proxy failure</html>",{status:503}),Response.json(null),Response.json([])]) {
    const api = createApi(null, async()=>response);
    await assert.rejects(api("reports",{}), error=>
      uncertainResponse(error) && !error.message.includes("proxy failure"));
  }
  const api = createApi(null,async()=>Response.json({error:"Check the report."},{status:409}));
  await assert.rejects(api("reports",{}),error=>error.status===409 && error.message==="Check the report." && !uncertainResponse(error));
});

test("staff lists accept arrays and operator authorization stays on the intended request",async()=>{
  const api = createApi(null,async(path,options)=>{
    assert.equal(options.method,"POST");
    if (path === "/api/staff/history") {
      assert.equal(options.headers.Authorization,"Bearer test");
      return Response.json([]);
    }
    assert.equal(options.headers.Authorization,undefined);
    return Response.json({opened:true});
  });
  assert.deepEqual(await api("staff/history",{},undefined,"Bearer test"),[]);
  assert.deepEqual(await api("practice/tour/open",{}),{opened:true});
});
