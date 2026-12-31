"use strict";
(()=>{
  const dialog=document.getElementById("installDialog");
  const button=document.getElementById("installPrompt");
  const status=document.getElementById("installStatus");
  const instructions=document.getElementById("installInstructions");
  const standalone=()=>window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;
  let promptEvent=null,installed=false;
  function refresh(){
    const alreadyInstalled=installed||standalone();
    button.hidden=alreadyInstalled||!promptEvent;
    instructions.hidden=alreadyInstalled||!!promptEvent;
    status.textContent=alreadyInstalled?"NewsReader is already installed on this device.":promptEvent?"Add NewsReader to your home screen.":"Open this link in your phone's browser, then follow the steps below.";
  }
  function open(){
    const settings=document.getElementById("settingsDialog");
    if(settings.open)settings.close();
    refresh();
    if(!dialog.open)dialog.showModal();
  }
  window.addEventListener("beforeinstallprompt",event=>{
    event.preventDefault();
    promptEvent=event;refresh();
  });
  window.addEventListener("appinstalled",()=>{
    installed=true;promptEvent=null;refresh();
  });
  button.addEventListener("click",async()=>{
    if(!promptEvent)return;
    const event=promptEvent;promptEvent=null;
    try{await event.prompt();const choice=await event.userChoice;if(choice.outcome==="accepted")installed=true;}
    catch{/* Manual instructions remain available if the browser declines. */}
    refresh();
  });
  document.getElementById("installApp").addEventListener("click",open);
  document.getElementById("closeInstall").addEventListener("click",()=>dialog.close());
  document.getElementById("doneInstall").addEventListener("click",()=>dialog.close());
  if(new URLSearchParams(location.search).get("install")==="1")open();
  if("serviceWorker" in navigator){
    navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{});
  }
})();
