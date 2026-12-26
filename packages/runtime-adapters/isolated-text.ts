/** Native-only text request. Never expose the binding to renderer or arbitrary IPC.
 * It describes a currently verified selected provider account/route, not credentials. */
export interface IsolatedTextBinding {
  runtimeId:string
  accountFingerprint:string
  modelId:string
  effort:string
  policyVersion:string
  tier:string
}

export interface IsolatedTextRuntime {
  prepareIsolatedText(modelId:string,effort:string,signal?:AbortSignal):Promise<IsolatedTextBinding>
  runIsolatedText(binding:IsolatedTextBinding,text:string,signal:AbortSignal,revalidate:()=>Promise<void>|void):Promise<string>
}

/** The process/transport did not prove termination. The calling authority must
 * retain its durable quarantine and must not start another run. */
export class IsolatedTextTerminationUncertain extends Error {
  constructor(){super('Isolated provider termination could not be confirmed. Do not retry until reconciled.');this.name='IsolatedTextTerminationUncertain'}
}
