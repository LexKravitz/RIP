"use strict";
(()=>{
  const dialog=document.getElementById("installDialog");
  const button=document.getElementById("installPrompt");
  const status=document.getElementById("installStatus");
  const instructions=document.getElementById("installInstructions");
  const standalone=()=>window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;
  let promptEvent=null,installed=false,accepted=false;
  function refresh(){
    const alreadyInstalled=installed||standalone();
    button.hidden=alreadyInstalled||accepted||!promptEvent;
    instructions.hidden=alreadyInstalled;
    status.textContent=alreadyInstalled?"Untracked News is already installed on this device.":accepted?"Installation requested. Check your home screen.":promptEvent?"Tap Install shortcut to add Untracked News to your home screen.":"To add a shortcut, follow the steps for your phone.";
  }
  function open(){
    // Keep the Settings dialog behind this one so unsaved settings aren't discarded.
    refresh();
    if(!dialog.open)dialog.showModal();
  }
  async function requestInstall(){
    if(installed||accepted||standalone()||!promptEvent){open();return;}
    const event=promptEvent;promptEvent=null;
    try{
      // Invoke prompt synchronously within the user's click; no intermediate tap.
      await event.prompt();
      const choice=await event.userChoice;
      if(choice.outcome==="accepted"){accepted=true;refresh();return;}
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
  document.getElementById("closeInstall").addEventListener("click",()=>dialog.close());
  document.getElementById("doneInstall").addEventListener("click",()=>dialog.close());
  if(new URLSearchParams(location.search).get("install")==="1")open();
  if("serviceWorker" in navigator){
    navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{});
  }
})();
