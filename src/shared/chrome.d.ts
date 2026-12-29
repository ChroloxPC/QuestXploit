/*
 * Minimal Chrome / WebExtensions API declarations for QuestXploit v1.0
 */
declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      tab?: tabs.Tab;
      url?: string;
    }
    interface LastError {
      message?: string;
    }
    type ContextType = string;
    const lastError: LastError | undefined;
    function getURL(path: string): string;
    function getManifest(): { version?: string; name?: string };
    const getContexts:
      | ((filter: {
          contextTypes?: ContextType[];
          documentUrls?: string[];
        }) => Promise<Array<Record<string, unknown>>>)
      | undefined;
    function sendMessage(message: unknown, callback?: (response: unknown) => void): Promise<unknown>;
    const onMessage: {
      addListener(
        cb: (
          message: unknown,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
    };
  }

  namespace tabs {
    interface Tab {
      id?: number;
      windowId?: number;
      url?: string;
      active?: boolean;
    }
    function query(queryInfo: { url?: string | string[] }, cb?: (tabs: Tab[]) => void): Promise<Tab[]>;
    function create(props: { url?: string; active?: boolean }): Promise<Tab>;
    function update(tabId: number, props: { active?: boolean }): Promise<Tab>;
    function sendMessage(tabId: number, message: unknown, cb?: (reply: unknown) => void): Promise<unknown>;
    const onRemoved: {
      addListener(cb: (tabId: number) => void): void;
    };
    const onUpdated: {
      addListener(cb: (tabId: number, changeInfo: { url?: string; status?: string }, tab: Tab) => void): void;
    };
  }

  namespace windows {
    function update(windowId: number, props: { focused?: boolean }): Promise<unknown>;
  }

  namespace storage {
    interface Area {
      get(
        keys?: string | string[] | Record<string, unknown> | null,
        cb?: (items: Record<string, unknown>) => void
      ): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>, cb?: () => void): Promise<void>;
      remove(keys: string | string[], cb?: () => void): Promise<void>;
    }
    const local: Area;
    const session: Area | undefined;
  }

  namespace declarativeNetRequest {
    type RuleActionType = string;
    type HeaderOperation = string;
    type ResourceType = string;
    interface Rule {
      id: number;
      priority: number;
      action: {
        type: RuleActionType;
        requestHeaders?: Array<{
          header: string;
          operation: HeaderOperation;
          value: string;
        }>;
      };
      condition: {
        urlFilter?: string;
        resourceTypes?: ResourceType[];
      };
    }
    function getDynamicRules(): Promise<Rule[]>;
    function updateDynamicRules(options: {
      addRules?: Rule[];
      removeRuleIds?: number[];
    }): Promise<void>;
  }

  namespace offscreen {
    type Reason = string;
    const createDocument:
      | ((params: {
          url: string;
          reasons: Reason[];
          justification: string;
        }) => Promise<void>)
      | undefined;
    const closeDocument: (() => Promise<void>) | undefined;
  }
}
