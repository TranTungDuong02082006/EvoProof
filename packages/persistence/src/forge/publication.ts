/** The coordinator must serialize the entire write with installation disable. */
export type PublicationIdentity = {
  installationId: string
  jobId: string
  generation: number
  resultDigest: string
}

export type PublicationFence = <T>(identity: PublicationIdentity, commit: () => Promise<T>) => Promise<T>
