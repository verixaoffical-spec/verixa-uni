// Anyone can put text in ?error= and send the link to someone, so only messages the server really sends are shown.
const KNOWN = ['GitHub sign in was cancelled', 'Atlassian sign in was cancelled',
  'Log in first', 'No Jira site found on this Atlassian account'];
const ALREADY_LINKED = /^GitHub account [\w-]{1,39} is already linked to another Verixa account$/;

// The usual reason is that Verixa was opened at another address, where the sign in cookie does not exist. GitHub and
// Atlassian always come back to the correct address, so the address of this page is the one to use (Req 1.10).
const EXPIRED = 'Sign in expired. Please try again';

export const urlError = (message: string) =>
  message === EXPIRED ? `Sign in expired. Always open Verixa at ${location.origin}, then try again.`
    : KNOWN.includes(message) || ALREADY_LINKED.test(message) ? message : 'Sign in could not be completed. Please try again.';
