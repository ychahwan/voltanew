import { createContext, useContext } from "react";

export interface AccountMenuValue {
  open: () => void;
  close: () => void;
}

export const AccountMenuContext = createContext<AccountMenuValue>({
  open: () => {},
  close: () => {},
});

export function useAccountMenu(): AccountMenuValue {
  return useContext(AccountMenuContext);
}
