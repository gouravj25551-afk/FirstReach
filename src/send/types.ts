export interface OutgoingEmail {
  /** Full "Name <email>" header value — composed by the caller, not the provider. */
  from: string;
  to: string;
  subject: string;
  text: string;
}

export interface SendResult {
  messageId: string;
  /** Gmail-only — lets reply detection look at the whole thread, not just one message. */
  threadId?: string;
}

export interface SendProvider {
  readonly name: string;
  send(message: OutgoingEmail): Promise<SendResult>;
}
