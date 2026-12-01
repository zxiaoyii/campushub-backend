/** Who the server believes is calling, once a bearer token has been verified. */
export interface AuthenticatedUser {
  readonly userId: string;
}
