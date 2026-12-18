const params = new URLSearchParams(location.search);
const persona = ["free","plus","pro","black"].includes(params.get("persona")) ? params.get("persona") : "free";
export const userId = "00000000-0000-4000-8000-000000000001";
export const profile = {id:userId, username:"QA " + persona, bio:"Fictional debugging account", status:"Testing WavoX", tier:persona, is_premium:persona!=="free", is_admin:false};
export const friends = [
 {id:"00000000-0000-4000-8000-000000000002",username:"Sample Alex",status:"Online"},
 {id:"00000000-0000-4000-8000-000000000003",username:"Sample Morgan",status:"Away"}
];
export const spaces = [{id:"00000000-0000-4000-8000-000000000004",name:"Example Space",description:"Synthetic group for layout checks",emoji:"🌊",role:"member"}];
export const privacy = {show_online:true,read_receipts:true,allow_friend_requests:true,location_default:"off"};
export const messages = (friend=friends[0]) => [
 {id:"qa-1",sender_id:friend.id,user_id:friend.id,sender:friend,receiver_id:userId,content:"This is a sample message for testing the chat layout.",type:"text",created_at:new Date(Date.now()-60000).toISOString()},
 {id:"qa-2",sender_id:userId,user_id:userId,sender:profile,receiver_id:friend.id,content:"And this is a fictional reply.",type:"text",created_at:new Date().toISOString()}
];
export const blocked = () => new Error("Read-only QA: changes are disabled.");
export const reject = async () => { throw blocked(); };
