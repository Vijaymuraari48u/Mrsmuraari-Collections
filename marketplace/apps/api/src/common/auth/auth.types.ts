export type Principal =
  | { typ: 'customer'; sub: number; email: string }
  | { typ: 'admin'; sub: number; email: string; perms: string[]; storeId: number | null }
  | { typ: 'vendor'; sub: number; email: string; vendorId: number; role: string }
  | { typ: 'affiliate'; sub: number; email: string };

export type PrincipalType = Principal['typ'];
