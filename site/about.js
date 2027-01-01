"use strict";
// Match the reader's local appearance setting without sending any data.
try {
  const theme=JSON.parse(localStorage.getItem("newsreader.preferences.v1"))?.theme;
  if(["dark","light","system"].includes(theme))document.documentElement.dataset.theme=theme;
}catch{/* Default dark mode also works when storage is disabled. */}
