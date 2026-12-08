import { profile, blocked } from "./fixtures.js";
const session={user:{id:profile.id,user_metadata:{username:profile.username}}};
function query(table) {
  let write=false, single=false;
  const chain = {
    then(resolve,reject) { const result=write?{data:null,error:blocked()}:{data:single?(table==="profiles"?{...profile}:null):[],count:0,error:null};return Promise.resolve(result).then(resolve,reject); },
    catch(fn){return this.then(undefined,fn);}
  };
  for(const method of ["select","eq","neq","in","or","order","limit","range","gte","gt","lte","lt","is","not","ilike","filter","abortSignal","match"]) chain[method]=()=>chain;
  for(const method of ["insert","update","upsert","delete"]) chain[method]=()=>{write=true;return chain;};
  for(const method of ["single","maybeSingle"]) chain[method]=()=>{single=true;return chain;};
  return chain;
}
const deny=async()=>({data:null,error:blocked()});
function channel(){const c={on:()=>c,subscribe:()=>c,send:deny,track:deny,unsubscribe:async()=>{},presenceState:()=>({})};return c;}
export const supabase={
 auth:{getSession:async()=>({data:{session},error:null}),getUser:async()=>({data:{user:session.user},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:deny,signInWithPassword:deny,signUp:deny,updateUser:deny,resetPasswordForEmail:deny},
 from:query, rpc:(name)=>{const c=query(""); if(name!=="wavox_wrapped_invitation_2026")c.update();else c.maybeSingle();return c;},
 channel,removeChannel:async()=>{},functions:{invoke:deny},storage:{from:()=>({upload:deny,remove:deny,download:deny,getPublicUrl:()=>({data:{publicUrl:""}})})}
};

export const createClient=()=>supabase;
