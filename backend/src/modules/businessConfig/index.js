// The business configuration: AI settings, business rules and their numbered versions (#40, #234).
// The only file of this module that other code may import. app.js also takes the routers, from routes.js.
export {
  createInitialConfigForBusiness,
  getActiveConfigForBusiness,
  getConfigVersionForBusiness,
  readAiPolicies,
} from './businessConfigService.js'
