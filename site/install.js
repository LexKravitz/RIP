"use strict";
(()=>{
  const dialog=document.getElementById("installDialog");
  const button=document.getElementById("installPrompt");
  const status=document.getElementById("installStatus");
  const instructions=document.getElementById("installInstructions");
  // Device info is used only to show the relevant help on this screen.
  const {userAgent="",platform="",maxTouchPoints=0}=window.navigator;
  const android=/Android/i.test(userAgent);
  const apple=/iPad|iPhone|iPod/i.test(userAgent)||(platform==="MacIntel"&&maxTouchPoints>1);
  const firefox=android&&/(Firefox|Fennec)/i.test(userAgent);
  const help=firefox?"installFirefox":android?"installAndroid":apple?"installApple":"installGeneric";
  const canUseNewInstall=()=>typeof window.navigator.install==="function";
  const standalone=()=>window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;
  let promptEvent=null,installed=false,accepted=false;
  function refresh(){
    const alreadyInstalled=installed||standalone();
    const canPrompt=canUseNewInstall()||!!promptEvent;
    button.hidden=alreadyInstalled||accepted||!canPrompt;
    for(const id of ["installFirefox","installAndroid","installApple","installGeneric"])document.getElementById(id).hidden=id!==help;
    instructions.hidden=alreadyInstalled;
    status.textContent=alreadyInstalled?"Untracked News is already installed on this device.":accepted?"Installation requested. Check your home screen.":canPrompt?"Tap Install shortcut to add Untracked News to your home screen.":firefox?"Firefox requires you to add a home-screen icon from its own menu.":"Your browser requires installation from its own menu.";
  }
  function open(){
    // Keep the Settings dialog behind this one so unsaved settings aren't discarded.
    refresh();
    if(!dialog.open){if(typeof showAppDialog==="function")showAppDialog(dialog);else dialog.showModal();}
  }
  async function requestInstall(){
    if(installed||accepted||standalone()||(!canUseNewInstall()&&!promptEvent)){open();return;}
    const event=promptEvent;promptEvent=null;
    try{
      // Invoke prompt synchronously within the user's click; no intermediate tap.
      if(canUseNewInstall()){
        await window.navigator.install();
        accepted=!installed;refresh();return;
      }
      await event.prompt();
      const choice=await event.userChoice;
      if(choice.outcome==="accepted"){accepted=!installed;refresh();return;}
    }catch{/* Manual instructions remain available if the browser declines. */}
    open();
  }
  window.addEventListener("beforeinstallprompt",event=>{
    event.preventDefault();
    promptEvent=event;refresh();
  });
  window.addEventListener("appinstalled",()=>{
    installed=true;accepted=false;promptEvent=null;refresh();
  });
  button.addEventListener("click",requestInstall);
  document.getElementById("installApp").addEventListener("click",requestInstall);
  document.getElementById("closeInstall").addEventListener("click",()=>{if(typeof closeAppDialog==="function")closeAppDialog(dialog);else dialog.close();});
  document.getElementById("doneInstall").addEventListener("click",()=>{if(typeof closeAppDialog==="function")closeAppDialog(dialog);else dialog.close();});
  if(new URLSearchParams(location.search).get("install")==="1")open();
  if("serviceWorker" in navigator){
    navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{});
  }
})();

