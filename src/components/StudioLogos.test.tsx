import React from "react";
import {createRoot} from "react-dom/client";
import {act} from "react-dom/test-utils";
import {StudioLogos} from "./StudioLogos";
test("only animation studios appear and logo links filter Discovery with the studio ID",async()=>{
 const original=global.fetch;
 global.fetch=jest.fn().mockResolvedValue({ok:true,json:async()=>({id:8888,logo:"https://image.tmdb.org/t/p/original/studio.png"})});
 const node=document.createElement("div");document.body.append(node);const root=createRoot(node);const select=jest.fn();
 try {
 await act(async()=>root.render(<StudioLogos studios={[{id:8888,name:"Studio",isAnimationStudio:true},{id:9,name:"Distributor",isAnimationStudio:false}]} onSelect={select}/>));
 expect(node.querySelectorAll("a")).toHaveLength(1);
 expect(node.querySelector("img")?.alt).toBe("Studio");
 expect(node.querySelector("a")?.getAttribute("href")).toContain("studio=8888");
 act(()=>node.querySelector("a")!.click());expect(select).toHaveBeenCalledWith(8888,"Studio");
 act(()=>node.querySelector("img")!.dispatchEvent(new Event("error")));expect(node.textContent).toBe("Studio");
 } finally {act(()=>root.unmount());node.remove();global.fetch=original;}
});
test("Gonzo and Lings logos get the black-text invert class",async()=>{
 const original=global.fetch;
 global.fetch=jest.fn().mockImplementation((url:string)=>{
  const id=Number(new URL(url,"https://example.com").searchParams.get("id"));
  return Promise.resolve({ok:true,json:async()=>({id,logo:"https://image.tmdb.org/t/p/original/studio.png"})});
 });
 const node=document.createElement("div");document.body.append(node);const root=createRoot(node);
 try {
  await act(async()=>root.render(<StudioLogos studios={[
   {id:9101,name:"Gonzo",isAnimationStudio:true},
   {id:9102,name:"Studio Lings",isAnimationStudio:true},
   {id:9103,name:"Colorful Studio",isAnimationStudio:true},
  ]}/>));
  const imgs=Array.from(node.querySelectorAll("img"));
  expect(imgs).toHaveLength(3);
  expect(imgs.filter((img)=>img.classList.contains("invert-black-text")).map((img)=>img.alt).sort()).toEqual(["Gonzo","Studio Lings"]);
 } finally {act(()=>root.unmount());node.remove();global.fetch=original;}
});
