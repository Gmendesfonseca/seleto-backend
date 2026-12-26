type Props = {
  readonly link: string;
};

export default function EmailChangeRequested({ link }: Props) {
  return (
    <>
      <h1>Email change requested</h1>
      <p>Hello,</p>
      <p>
        Someone signed in to your account asked to change its email address. Nothing changes until
        the new address is confirmed.
      </p>
      <p>If this was not you, reset your password now and contact our support team.</p>
      <p>
        <a href={link}>Open Seleto</a>
      </p>
      <p>Thank you,</p>
      <p>The Seleto team</p>
    </>
  );
}
