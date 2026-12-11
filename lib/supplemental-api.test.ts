import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc:vi.fn(), from:vi.fn() }));
vi.mock("@supabase/supabase-js",() => ({createClient:() => mocks}));
vi.mock("@/lib/supabase-config",() => ({supabaseUrl:"https://example.invalid",supabasePublishableKey:"test-public"}));
import { POST } from "../app/api/ingest-feeds/route";
import { GET } from "../app/api/feeds/route";
const payload={kind:"shopping",generatedAt:"2026-09-07T00:00:00Z",status:"ready",items:[{id:"1",type:"shopping",category:"digital",title:"무선 키보드",sourceUrl:"https://example.org/search"}]};
const request=(body:unknown,token=true) => new Request("http://localhost/api/ingest-feeds",{method:"POST",headers:token?{authorization:"Bearer test-token"}:{},body:JSON.stringify(body)});
describe("supplemental routes",() => {
  beforeEach(() => vi.clearAllMocks());
  it("rejects missing auth before database access",async() => {expect((await POST(request(payload,false))).status).toBe(401);expect(mocks.rpc).not.toHaveBeenCalled();});
  it("rejects oversized body without RPC",async() => {expect((await POST(request({data:"x".repeat(2_000_001)}))).status).toBe(413);expect(mocks.rpc).not.toHaveBeenCalled();});
  it("rejects malformed payload without RPC",async() => {expect((await POST(request({}))).status).toBe(400);expect(mocks.rpc).not.toHaveBeenCalled();});
  it("returns unauthorized honestly",async() => {mocks.rpc.mockReturnValue({abortSignal:async() => ({error:{message:"unauthorized"}})});expect((await POST(request(payload))).status).toBe(401);});
  it("reports database read failure, never success/null",async() => {mocks.from.mockReturnValue({select:() => ({abortSignal:async() => ({error:{code:"missing_table"}})})});const response=await GET();expect(response.status).toBe(502);expect((await response.json()).ok).toBe(false);expect(response.headers.get("cache-control")).toContain("no-store");});
  it("returns explicit missing feeds only after successful empty read",async() => {mocks.from.mockReturnValue({select:() => ({abortSignal:async() => ({data:[],error:null})})});expect(await (await GET()).json()).toEqual({ok:true,feeds:{automotive:null,shopping:null}});});
  it("isolates one invalid row without hiding the other valid feed",async() => {
    mocks.from.mockReturnValue({select:() => ({abortSignal:async() => ({data:[{kind:"shopping",generated_at:payload.generatedAt,status:payload.status,items:payload.items},{kind:"automotive",generated_at:payload.generatedAt,status:"ready",items:[]}],error:null})})});
    const response=await GET(),body=await response.json();
    expect(response.status).toBe(200);expect(body.ok).toBe(true);expect(body.feeds.shopping.items).toHaveLength(1);expect(body.feeds.automotive).toBeNull();expect(body.errors.automotive).toBeDefined();expect(body.errors.shopping).toBeUndefined();
  });
});
