chrome.action.onClicked.addListener(async tab=>{
  if(new URL(tab.url).hostname !== 'www.libtv.com'){
    await chrome.action.setBadgeText({tabId:tab.id,text:'Lib?'})
    return
  }
  await chrome.action.setBadgeText({tabId:tab.id,text:''})
  await chrome.scripting.executeScript({target:{tabId:tab.id},files:['pack.js']})
})
