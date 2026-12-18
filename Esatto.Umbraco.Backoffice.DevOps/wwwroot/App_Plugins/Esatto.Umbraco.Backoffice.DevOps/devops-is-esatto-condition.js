import { UmbConditionBase as i } from "@umbraco-cms/backoffice/extension-registry";
import { f as n } from "./api.js";
let e;
function a() {
  return e ??= n().then((t) => t.isEsatto).catch((t) => {
    throw e = void 0, t;
  }), e;
}
class h extends i {
  constructor(o, s) {
    super(o, s), this.permitted = !0, a().then(
      (r) => {
        this.permitted = r;
      },
      () => {
      }
    );
  }
}
export {
  h as default
};
//# sourceMappingURL=devops-is-esatto-condition.js.map
