// A condition for a manifest: met when the signed-in person is Esatto. It keeps the Tic-Tac and Notifications tabs from a client, who has no
// use for them (the server refuses them anyway). Until the server has answered, and when it cannot be asked, the tab stays: a hiccup must not
// take a tab away from Esatto, and the server is the lock, not this.

import type { UmbControllerHost } from '@umbraco-cms/backoffice/controller-api';
import type { UmbConditionConfigBase } from '@umbraco-cms/backoffice/extension-api';
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry';
import { getAgentMe } from './api.js';

// One question for all the tabs that ask, and a failed one is asked again by the next.
let answer: Promise<boolean> | undefined;

function whoAmI(): Promise<boolean> {
  answer ??= getAgentMe()
    .then((me) => me.isEsatto)
    .catch((failure: unknown) => {
      answer = undefined;
      throw failure;
    });
  return answer;
}

export default class EsattoDevOpsIsEsattoCondition extends UmbConditionBase<UmbConditionConfigBase> {
  constructor(host: UmbControllerHost, args: { config: UmbConditionConfigBase; onChange: (permitted: boolean) => void }) {
    super(host, args);
    this.permitted = true;
    whoAmI().then(
      (isEsatto) => {
        this.permitted = isEsatto;
      },
      () => {
        // not known: the tab stays
      },
    );
  }
}
