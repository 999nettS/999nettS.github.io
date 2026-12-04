(()=>{
  if('serviceWorker' in navigator){
    window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
  }

  const button=document.querySelector('[data-install]');
  const help=document.querySelector('#install-help');
  if(!button||!help)return;

  const copy={
    en:{install:'Install app',help:'Installation help',installed:'NEX Launavakt is installed on this device.'},
    is:{install:'Setja upp forrit',help:'Uppsetningarhjálp',installed:'NEX Launavakt er uppsett á þessu tæki.'}
  };
  let pendingPrompt=null,requesting=false,installed=false;

  function render(){
    const labels=copy[document.documentElement.lang]||copy.en;
    button.hidden=installed;
    button.disabled=requesting;
    button.textContent=pendingPrompt||requesting?labels.install:labels.help;
    if(installed){
      help.textContent=labels.installed;
      help.hidden=false;
    }
  }

  function revealInstructions(){
    help.hidden=false;
    help.setAttribute('tabindex','-1');
    help.focus();
  }

  function confirmInstallation(){
    installed=true;
    pendingPrompt=null;
    render();
  }

  render();
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    if(installed)return;
    pendingPrompt=event;
    render();
  });
  document.addEventListener('change',event=>{
    if(event.target.matches?.('.language-control'))render();
  });
  button.addEventListener('click',async()=>{
    if(installed||requesting)return;
    const prompt=pendingPrompt;
    if(!prompt){
      revealInstructions();
      return;
    }

    pendingPrompt=null;
    requesting=true;
    render();
    try{
      await prompt.prompt();
      await prompt.userChoice;
    }catch{
      // Browsers can invalidate an install event before the click.
    }finally{
      requesting=false;
      render();
      if(!installed)revealInstructions();
    }
  });
  window.addEventListener('appinstalled',confirmInstallation);
})();
