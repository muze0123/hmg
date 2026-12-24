/** One saved, complete regulation subtask per execution module; upstream tasks are approved. */
export const SUBMISSION_EXAMPLES = [
  {project:'PROJ-0085',name:'技术资料可提交任务',module:'technical',type:'technical'},
  {project:'PROJ-0087',name:'测试记录可提交任务',module:'testing',type:'test'},
  {project:'PROJ-0089',name:'报告可提交任务',module:'reports',type:'report'},
  {project:'PROJ-0091',name:'证书可提交任务',module:'certificates',type:'certificate'},
] as const;
