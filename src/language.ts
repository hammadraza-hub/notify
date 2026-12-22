import {createContext,useContext} from 'react';
export const Language = createContext(false);
const translations: Record<string,string> = {
  'Home':'Home','Follow Up':'Follow Up','History':'Record','Settings':'Settings',
  'Pending':'Baqi','Scheduled':'Tay shuda','Overdue':'Der hui','Done':'Mukammal',
  'Set up monitoring':'Monitoring shuru karein','Monitoring is on':'Monitoring jaari hai',
  'Monitoring is paused':'Monitoring band hai','Connecting to Android':'Android se rabta ho raha hai',
  'Allow notification access':'Notification access dein','Check notification access':'Access check karein',
  'Watched apps':'Chuni hui apps','Monitored apps':'Monitor ki hui apps','Manage':'Badlein',
  'Watched specific chat':'Khaas chat','Urgent keywords':'Zaroori alfaaz','Alert Mode':'Alert ka tareeqa',
  'Monitoring':'Nigrani','Alerts and reminders':'Alerts aur reminders','Android notifications':'Android notifications',
  'Message alert sound':'Message ki awaaz','Full-screen alarm':'Poori screen ka alarm','Exact reminders':'Waqt par reminder',
  'App language':'App ki zaban','Language':'Zaban','Appearance':'Rang aur andaaz',
  'Basic (free)':'Basic (muft)','Restore purchases':'Khareedari bahaal karein','What Basic keeps':'Basic mein kya rahega',
  'Rate on Google Play':'Google Play par rating dein','Feedback and suggestions':'Raaye aur tajaveez',
  'Protection & alerts':'Hifazat aur alerts','Watch my apps':'Meri apps monitor karein',
  'Quiet hours':'Khamoshi ka waqt','Quiet hours schedule':'Khamoshi ke auqat','Snooze length':'Snooze ka waqt',
  'Test alarm':'Alarm check karein','More options':'Mazeed options','Fewer options':'Kam options',
  'Alarm rules and presets':'Alarm ke rules aur presets','Alarm rules':'Alarm ke rules','Alert profiles':'Alert profiles',
  'Default profile':'Pehli profile','Setup presets':'Tayyar settings','Reminders':'Yaad dehani',
  'Follow-up rules & work hours':'Follow Up rules aur kaam ke auqat','Default reminder icon':'Reminder ka icon',
  'Default reminder colour':'Reminder ka rang','History and privacy':'Record aur privacy',
  'Save message text in history':'Message ka text save karein','Keep history for':'Record kitne din rakhein',
  'Lock saved messages':'Saved messages par lock lagayen','Export history':'Record file mein save karein',
  'Clear history now':'Record saaf karein','Theme':'Theme','Use wallpaper colours':'Wallpaper ke rang lagayen',
  'Backup':'Backup','Export rules':'Rules save karein','Import rules':'Rules wapas layen',
  'Listener health':'Listener ki halat','Run diagnostics':'System check karein','Background heartbeat':'Background mein check',
  'Help improve Priority Alerts':'Priority Alerts behtar banayen','Send crash reports':'Crash reports bhejein',
  'Share usage statistics':'Istemaal ke aankray bhejein','Diagnostics':'Jaanch','Backend diagnostics':'Backend ki jaanch',
  'About':'App ke baare mein','Your notifications stay on this phone':'Notifications isi phone par rehti hain',
  'Privacy Policy':'Privacy Policy','Terms of Use':'Istemaal ki sharaait','Phone language':'Phone ki zaban',
  'Follow the system':'Phone ke mutabiq','Light':'Roshan','Dark':'Gehra','Add rule':'Rule shamil karein',
  'Clear':'Saaf karein','Delete':'Hata dein','Edit':'Badlein','Save to Pending':'Baqi mein rakhein',
  'Remind later':'Baad mein yaad dilayen','Mark done':'Mukammal karein','Save schedule':'Waqt save karein',
  'Test message alert':'Message alert check karein','Check for updates':'Update check karein','Unlock':'Lock kholein',
};
export function translate(roman:boolean,s:string){return roman?(translations[s]??s):s}
export function useLabel(){
  const roman=useContext(Language);
  return (s:string)=>roman?(translations[s]??s):s;
}
