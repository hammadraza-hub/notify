import React, {useState, type ReactNode} from 'react';
import { useLabel } from './language';
import {Alert, Linking, Pressable, Share, Switch, View} from 'react-native';
import {Text, TextInput} from './typography';
import {Button, Card, Icon, SectionTitle, Sheet, colors, type IconName} from './ui';
import {alerts, type DeviceState, type DeviceAction, type MonitorOptions} from './native';
import type {usePremium} from './PremiumSheet';

type Rule={field:string; time:string; value:string};
export type Options={
  snooze:number; quiet:boolean; quietStart:number; quietEnd:number; workStart:number; workEnd:number;
  alarmRules:Rule[]; followRules:Rule[]; followMode:string; delay:number; icon:string; colour:string;
  keepText:boolean; days:number; lock:boolean; theme:string; wallpaper:boolean; language:string;
  heartbeat:boolean; profile:string; volume:number; vibrate:boolean; repeats:number;
};
export const defaults:Options={
  snooze:5,quiet:false,quietStart:1320,quietEnd:420,workStart:540,workEnd:1020,
  alarmRules:[],followRules:[],followMode:'off',delay:15,icon:'Bell',colour:'Default',
  keepText:true,days:7,lock:false,theme:'system',wallpaper:false,language:'system',
  heartbeat:false,profile:'Default',volume:100,vibrate:true,repeats:0,
};
export function optionsOf(state:DeviceState|null):Options {
  return {...defaults,...JSON.parse(state?.options || '{}')};
}
type Save=(data:Partial<Options>)=>Promise<boolean>;
function Row({icon,title,detail,onPress,toggle,disabled=false,danger=false}:{
  icon:IconName;title:string;detail?:string;onPress?:()=>void;toggle?:boolean;disabled?:boolean;danger?:boolean;
}) {
  const label=useLabel();
  return <Pressable className="min-h-16 flex-row items-center gap-3 px-4 py-4 active:opacity-70"
    accessibilityRole={toggle!==undefined?'switch':onPress?'button':undefined}
    accessibilityState={{checked:toggle,disabled}} disabled={!onPress||disabled} onPress={onPress}>
    <View className="size-10 items-center justify-center rounded-full" style={{backgroundColor:danger?'#FDE6E6':'#DCEFFF'}}>
      <Icon name={icon} size={20} color={danger?'#9D3434':'#085786'}/>
    </View>
    <View className="flex-1 gap-1">
      <Text className="text-base font-semibold text-ink">{label(title)}</Text>
      {!!detail&&<Text className="text-sm text-muted">{detail}</Text>}
    </View>
    {toggle!==undefined?<View pointerEvents="none"><Switch accessible={false} disabled={disabled} value={toggle}
      trackColor={{true:colors.brand}}/></View>:onPress?<Icon name="chevron-right" color={colors.muted}/>:null}
  </Pressable>
}
function Group({title,children}:{title:string;children:ReactNode}) {
  return <View className="mb-5"><SectionTitle>{title}</SectionTitle><Card>
    {React.Children.toArray(children).map((c,i)=><React.Fragment key={i}>{i>0&&<View className="ml-16 h-px bg-outline"/>}{c}</React.Fragment>)}
  </Card></View>
}
function Pick({items,value,choose}:{items:readonly string[];value:string;choose:(v:string)=>void}) {
  return <View className="flex-row flex-wrap gap-2">{items.map(v=>
    <Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:value===v}} onPress={()=>choose(v)}
      className={`min-h-11 flex-row items-center gap-2 rounded-2xl border px-3 ${value===v?'bg-brand-soft border-brand':'bg-card border-outline'}`}>
      <Icon name={value===v?'check-circle':'circle'} color={value===v?colors.brand:colors.muted} size={17}/>
      <Text className="text-sm font-semibold text-ink">{v}</Text>
    </Pressable>)}</View>
}
function Step({value,min,max,by=1,onChange,title}:{value:number;min:number;max:number;by?:number;onChange:(v:number)=>void;title:string}) {
  return <View className="flex-row items-center justify-center gap-3 py-2">
    {[-1,0,1].map(n=> n===0?<Text key={n} className="text-base font-semibold text-ink">{title}</Text>:
      <Pressable key={n} accessibilityRole="button" accessibilityLabel={(n>0?'Increase ':'Decrease ')+title}
        disabled={n>0?value>=max:value<=min} onPress={()=>onChange(Math.min(max,Math.max(min,value+by*n)))}
        className="size-12 items-center justify-center rounded-full bg-brand-soft">
        <Icon name={n>0?'plus':'minus'} color={colors.brand} />
      </Pressable>)}
  </View>
}
function timeLabel(value:number) {return [Math.floor(value/60),value%60].map(n=>String(n).padStart(2,'0')).join(':')}
function Hours({from,to,apply}:{from:number;to:number;apply:(a:number,b:number)=>void}) {
  const [a,setA]=useState(timeLabel(from)),[b,setB]=useState(timeLabel(to));
  return <View className="gap-3">
    <Text className="text-sm text-muted">Start and end in local time (HH:MM). Overnight ranges are supported.</Text>
    <View className="flex-row gap-3">
      <TextInput accessibilityLabel="Start time" className="flex-1 rounded-xl border border-outline p-3 text-base text-ink" value={a} onChangeText={setA} maxLength={5}/>
      <TextInput accessibilityLabel="End time" className="flex-1 rounded-xl border border-outline p-3 text-base text-ink" value={b} onChangeText={setB} maxLength={5}/>
    </View>
    <Button label="Save hours" onPress={()=>{
      if(![a,b].every(v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v))||a===b) return Alert.alert('Enter two different times, e.g. 22:00 and 07:00');
      const minutes=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3));
      apply(minutes(a),minutes(b));
    }}/>
  </View>
}
export function Rules({follow,o,save}:{follow:boolean;o:Options;save:Save}) {
  const [field,setField]=useState('words'),[time,setTime]=useState('any'),[value,setValue]=useState('');
  const list=follow?o.followRules:o.alarmRules;
  const write=(rules:Rule[])=>save(follow?{followRules:rules}:{alarmRules:rules});
  return <View className="gap-3">
    <Text className="text-sm text-muted">{follow?'Pending creates an unscheduled suggestion. Schedule adds a timed reminder. Only matching new messages qualify.':'Rules narrow your Alert Mode. Match any rule, or leave the list empty for no extra filter. Quiet hours still apply.'}</Text>
    {follow&&<><Pick items={['off','pending','schedule']} value={o.followMode} choose={v=>void save({followMode:v})}/>
      {o.followMode==='schedule'&&<Step min={5} max={240} by={5} title={o.delay+' min delay'} value={o.delay} onChange={delay=>void save({delay})}/>}</>}
    {list.map((r,i)=><Row key={i} title={r.value} detail={r.field+' · '+r.time} icon="trash-2" onPress={()=>Alert.alert('Remove rule?',r.value,[{text:'Cancel'},{text:'Remove',onPress:()=>void write(list.filter((_,j)=>j!==i))}])}/>)}
    <Text className="text-base font-bold text-ink">Match by</Text>
    <Pick items={['sender','chat','words']} value={field} choose={setField}/>
    <TextInput className="rounded-xl border border-outline px-3 py-3 text-base text-ink" accessibilityLabel="Rule text"
      placeholder={field==='words'?'Words in title or message':'Exact '+field+' name'} placeholderTextColor={colors.muted}
      maxLength={80} value={value} onChangeText={setValue}/>
    <Pick items={['any','work','outside']} value={time} choose={setTime}/>
    <Button label="Add rule" disabled={!value.trim()||list.length>=50} onPress={async()=>{
      if(list.some(r=>r.field===field&&r.time===time&&r.value===value.trim()))return Alert.alert('Rule already exists');
      if(await write([...list,{field,time,value:value.trim()}]))setValue('');
    }}/>
    <Text className="text-base font-bold text-ink">Work hours · all rules</Text>
    <Hours from={o.workStart} to={o.workEnd} apply={async(workStart,workEnd)=>{if(await save({workStart,workEnd}))Alert.alert('Work hours saved')}}/>
  </View>
}

type Props={state:DeviceState;premium:ReturnType<typeof usePremium>;openPremium:()=>void;clear:()=>void;apps:()=>void;
  device:(name:DeviceAction)=>void;configure:(d:MonitorOptions)=>Promise<boolean>;save:Save;refresh:()=>Promise<void>};
export function SettingsPanel({state,premium,openPremium,clear,apps,device,configure,save,refresh}:Props) {
  const label=useLabel();
  const o=optionsOf(state);
  const [sheet,show]=useState(''),[extra,expand]=useState(false);
  const [comment,write]=useState('');
  const close=()=>show('');
  const edit=(data:Partial<Options>)=>void save(data);
  async function file(op:string) {
    try {
      if(state.locked&&op!=='import'&&op!=='apply'&&!await alerts.document('auth'))return;
      const result=await alerts.document(op);
      if(!result)return;
      if(op==='import')Alert.alert('Apply imported settings?',result,[{text:'Cancel'},{text:'Apply',onPress:()=>void file('apply')}]);
      else {Alert.alert(op==='apply'?'Settings restored':'File saved');void refresh()}
    }catch(e){Alert.alert('Could not finish',String(e))}
  }
  async function changeLock(){
    try{if(await alerts.document('auth'))await save({lock:!o.lock})}catch(e){Alert.alert('Screen lock required',String(e))}
  }
  const preset=(name:string,detail:string,monitor:MonitorOptions,changes:Partial<Options>)=>(
    <Row icon="sliders" title={name} detail={detail} onPress={()=>Alert.alert('Apply '+name+'?',detail,[
      {text:'Cancel'},{text:'Apply',onPress:async()=>{if(await configure(monitor)&&await save(changes))close()}}
    ])}/>);
  const profile=(name:string,volume:number,repeats:number,vibrate:boolean)=>(
    <Row icon={o.profile===name?'check-circle':'circle'} title={name} detail={volume+'% · '+(repeats||'loop')+' plays · vibration '+(vibrate?'on':'off')}
       onPress={()=>edit({profile:name,volume,repeats,vibrate})}/>);
  return <>
    <Group title="Priority Alerts Premium">
      <Row icon="award" title={premium.state.owned?'Premium':'Basic (free)'} detail={premium.state.owned?'Choose a theme and alert tone':'See optional themes and sounds. Core features stay free.'} onPress={openPremium}/>
      <Row icon="rotate-ccw" title="Restore purchases" detail="Check this Play account. History stays on this phone." onPress={()=>{openPremium();void premium.run('restore')}}/>
      <Row icon="check-square" title="What Basic keeps" detail="Review your watched apps, rules and alert profile." onPress={()=>show('What Basic keeps')}/>
      <Row icon="star" title="Rate on Google Play" detail="Open the public store listing" onPress={()=>void Linking.openURL('market://details?id=notify.notificationassist.alertapp').catch(()=>Linking.openURL('https://play.google.com/store/apps/details?id=notify.notificationassist.alertapp')).catch(()=>Alert.alert('Store unavailable'))}/>
      <Row icon="message-square" title="Feedback and suggestions" detail="Report an issue or suggest a feature" onPress={()=>show('Feedback and suggestions')}/>
    </Group>
    <Group title="Protection & alerts">
      <Row icon="shield" title="Watch my apps" detail="Pause new notifications without cancelling reminders." toggle={state.enabled}
        onPress={()=>!state.enabled&&!state.allApps&&!state.selected.length?apps():void configure({enabled:!state.enabled})}/>
      {!state.access&&<Row icon="unlock" title="Allow notification access" onPress={()=>device('listenerSettings')}/>}
      <Row icon="moon" title="Quiet hours" detail="Silence incoming alerts. Scheduled reminders still work." toggle={o.quiet} onPress={()=>edit({quiet:!o.quiet})}/>
      {o.quiet&&<Row icon="clock" title="Quiet hours schedule" detail={timeLabel(o.quietStart)+' – '+timeLabel(o.quietEnd)} onPress={()=>show('Quiet hours')}/>}
      <View className="py-2"><Text className="text-center text-base font-semibold text-ink">{label('Snooze length')}</Text>
        <Step title={o.snooze+' min'} value={o.snooze} min={1} max={60} onChange={snooze=>edit({snooze})}/></View>
      <Row icon="bell" title="Test alarm" detail="Preview ringing with your current sound settings" onPress={()=>device('testAlarm')}/>
      <Row icon={extra?'chevron-up':'chevron-down'} title={extra?'Fewer options':'More options'} onPress={()=>expand(!extra)}/>
      {extra&&<Row icon="volume-2" title="Message alert sound" onPress={()=>device(state.posting?'alertSoundSettings':'postingPermission')}/>}
      {extra&&<Row icon="smartphone" title="Test message alert" onPress={()=>device('testMessageAlert')}/>}
    </Group>
    <Group title="Alarm rules and presets">
      <Row icon="clock" title="Alarm rules" detail={o.alarmRules.length+' rules · sender, chat or words'} onPress={()=>show('Alarm rules')}/>
      <Row icon="music" title="Alert profiles" detail="Tone, repeats, vibration and volume" onPress={()=>show('Alert profiles')}/>
      <Row icon="star" title="Default profile" detail={o.profile+' · shared by all watched apps'} onPress={()=>show('Alert profiles')}/>
      <Row icon="sliders" title="Setup presets" detail="Preview changes before applying" onPress={()=>show('Setup presets')}/>
    </Group>
    <Group title="Reminders">
      <Row icon="zap" title="Follow-up rules & work hours" detail={o.followRules.length+' rules · '+o.followMode} onPress={()=>show('Follow Up Rules')}/>
      <Row icon="bell" title="Default reminder icon" detail={o.icon} onPress={()=>show('Reminder icon')}/>
      <Row icon="droplet" title="Default reminder colour" detail={o.colour} onPress={()=>show('Reminder colour')}/>
    </Group>
    <Group title="History and privacy">
      <Row icon="message-circle" title="Save message text in history" detail="Off hides text for new entries. Previous messages are unchanged." toggle={o.keepText} onPress={()=>edit({keepText:!o.keepText})}/>
      <Row icon="calendar" title="Keep history for" detail={o.days+' days · pinned and archived entries are kept'} onPress={()=>show('Keep history for')}/>
      <Row icon="lock" title="Lock saved messages" detail="Require Android screen lock for History and Follow Ups." toggle={o.lock} onPress={()=>void changeLock()}/>
      <Row icon="download" title="Export history" detail="Save a CSV or JSON file" onPress={()=>show('Export history')}/>
      <Row icon="trash-2" title="Clear history now" danger onPress={async()=>{try{if(!state.locked||await alerts.document('auth'))clear()}catch(e){Alert.alert(String(e))}}}/>
    </Group>
    <Group title="Language">
      <Row icon="globe" title="App language" detail={{system:'Phone language',en:'English',ur:'Roman Urdu'}[o.language]} onPress={()=>show('App language')}/>
    </Group>
    <Group title="Appearance">
      <Row icon="sun" title="Theme" detail={o.theme} onPress={()=>show('Theme')}/>
      <Row icon="image" title="Use wallpaper colours" detail="Android 12 and newer" toggle={o.wallpaper} disabled={!state.accent} onPress={()=>edit({wallpaper:!o.wallpaper})}/>
    </Group>
    <Group title="Backup">
      <Row icon="upload" title="Export rules" detail="Apps, keywords, rules and profile. Excludes messages and chat filters." onPress={()=>Alert.alert('Save configuration?','The file includes app names and rule text. Choose a private folder.',[{text:'Cancel'},{text:'Save',onPress:()=>void file('rules')}])}/>
      <Row icon="download" title="Import rules" detail="Preview a backup before restoring it" onPress={()=>void file('import')}/>
    </Group>
    <Group title="Listener health">
      <Row icon="activity" title="Run diagnostics" detail={state.lastCapture} onPress={()=>{void refresh();show('Run diagnostics')}}/>
      <Row icon="heart" title="Background heartbeat" detail="Request a listener check about every 30 minutes. Android may delay it." toggle={o.heartbeat} onPress={()=>edit({heartbeat:!o.heartbeat})}/>
    </Group>
    <Group title="Help improve Priority Alerts">
      <Row icon="alert-circle" title="Send crash reports" toggle={false} disabled detail="Off · no reporting provider configured"/>
      <Row icon="bar-chart-2" title="Share usage statistics" toggle={false} disabled detail="Off · no analytics service configured"/>
    </Group>
    {sheet!==''&&<Sheet title={sheet} close={close}><View className="gap-3 pb-4">
      {sheet==='What Basic keeps'&&<>
        <Text className="text-base text-ink">Monitoring, History, rules and reminders stay free. Select your apps and defaults below.</Text>
        <Button label="Watched apps" onPress={()=>{close();apps()}}/>
        <Button label="Alarm rules" variant="quiet" onPress={()=>show('Alarm rules')}/>
        <Button label="Default profile" variant="quiet" onPress={()=>show('Alert profiles')}/>
      </>}
      {sheet==='Feedback and suggestions'&&<>
        <TextInput className="min-h-32 rounded-xl border border-outline p-3 text-base text-ink" value={comment} multiline maxLength={2000}
          placeholder="Describe a problem or share an idea" placeholderTextColor={colors.muted} onChangeText={write}/>
        <Text className="text-sm text-muted">Choose a recipient in Android Share. Only your text and app version are included.</Text>
        <Button label="Share feedback" disabled={!comment.trim()} onPress={()=>void Share.share({message:'Priority Alerts '+state.appVersion+'\n'+comment.trim()}).catch(()=>Alert.alert('Sharing unavailable'))}/>
      </>}
      {sheet==='Quiet hours'&&<Hours from={o.quietStart} to={o.quietEnd} apply={async(quietStart,quietEnd)=>{if(await save({quietStart,quietEnd}))close()}}/>}
      {(sheet==='Alarm rules'||sheet==='Follow Up Rules')&&<Rules follow={sheet==='Follow Up Rules'} o={o} save={save}/>}
      {sheet==='Alert profiles'&&<>
        {profile('Default',100,0,true)}{profile('Gentle',40,1,false)}{profile('Strong',100,5,true)}
        <Text className="text-sm text-muted">Volume and repeats apply to the ringing screen. Android controls channel sound and vibration. Loop stops after 45 seconds.</Text>
        <Step title={o.volume+'% volume'} value={o.volume} min={10} max={100} by={10} onChange={volume=>edit({profile:'Custom',volume})}/>
        <Step title={o.repeats?o.repeats+' plays':'Loop'} value={o.repeats} min={0} max={10} onChange={repeats=>edit({profile:'Custom',repeats})}/>
        <Row icon="smartphone" title="Vibration" toggle={o.vibrate} onPress={()=>edit({profile:'Custom',vibrate:!o.vibrate})}/>
        <Button label={'Tone · '+premium.state.tone} onPress={()=>{close();openPremium()}}/>
        <Button label="Test alarm" variant="quiet" onPress={()=>device('testAlarm')}/>
      </>}
      {sheet==='Setup presets'&&<>
        <Text className="text-sm text-muted">Your app selection, monitoring switch, saved rules and reminders are preserved.</Text>
        {preset('Freelancer','All Messages, no quiet hours, 5 minute snooze.',{alertMode:'all'},{quiet:false,snooze:5})}
        {preset('Business messages','Keywords Only and quiet hours from 18:00 to 09:00. Check your urgent keywords.',{alertMode:'keywords'},{quiet:true,quietStart:1080,quietEnd:540})}
        {preset('History only','Save messages without immediate alerts. Disable automatic follow-ups.',{alertMode:'history'},{followMode:'off'})}
        {preset('Manual follow-ups','Turn off automatic follow-ups. Keep the current Alert Mode.',{},{followMode:'off'})}
      </>}
      {sheet==='Reminder icon'&&<Pick items={['Bell','Star','Clock']} value={o.icon} choose={icon=>edit({icon})}/>}
      {sheet==='Reminder colour'&&<Pick items={['Default','Blue','Orange','Purple']} value={o.colour} choose={colour=>edit({colour})}/>}
      {sheet==='Keep history for'&&<Pick items={['1','3','7','14','30','90']} value={String(o.days)} choose={v=>{
        const days=Number(v);
        if(days<o.days) Alert.alert('Shorten retention?', 'Older unpinned and unarchived entries will be permanently removed.',[{text:'Cancel'},{text:'Apply',style:'destructive',onPress:()=>edit({days})}]);
        else edit({days});
      }}/>}
      {sheet==='Export history'&&<>
        <Text className="text-base text-ink">The file can contain private messages. Choose a trusted location. Copies outside this app are not covered by the app lock.</Text>
        {['csv','json'].map(k=><Button key={k} label={k.toUpperCase()} onPress={()=>{close();void file(k)}}/>)}
      </>}
      {sheet==='App language'&&<>
        <Text className="text-sm text-muted">Main screens and reminder labels. Saved messages keep their original text. Some technical options remain in English.</Text>
        {Object.entries({system:'Phone language',en:'English',ur:'Roman Urdu'}).map(([k,v])=><Row key={k} title={v} icon={k===o.language?'check-circle':'circle'} onPress={()=>edit({language:k})}/>)}
      </>}
      {sheet==='Theme'&&Object.entries({system:'Follow the system',light:'Light',dark:'Dark'}).map(([k,v])=><Row key={k} title={v} icon={k===o.theme?'check-circle':'circle'} onPress={()=>edit({theme:k})}/>)}
      {sheet==='Run diagnostics'&&<>
        {([['Notification access',state.access],['Monitoring',state.enabled],['Listener connected',state.connected],['Posting allowed',state.posting],['Sound configured',state.alertSound],['Full-screen access',state.fullScreenAllowed],['Exact reminders',state.exact]] as const).map(([title,ok])=>
          <Row key={title} title={title} icon={ok?'check-circle':'alert-circle'} detail={ok?'OK':'Check Android permissions or settings'}/>)}
        <Button label="Check again" onPress={()=>void refresh()}/>
      </>}
    </View></Sheet>}
  </>;
}
