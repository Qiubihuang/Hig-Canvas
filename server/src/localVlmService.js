const disabled=async()=>{throw Error('已停用本地模型，请选择在线服务')};
export const localVlm={
  getStatus:()=>({model:'已停用',downloaded:false,workerAlive:false,loadedInVram:false}),
  isModelDownloaded:()=>false,unload:async()=>({ok:true}),captionImage:disabled,chatText:disabled
};
