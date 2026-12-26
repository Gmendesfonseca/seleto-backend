type Props = {
  readonly link: string;
};

export default function EmailChanged({ link }: Props) {
  return (
    <>
      <h1>Your email address changed</h1>
      <p>Hello,</p>
      <p>
        The email address of your account was changed. This address no longer signs in to it, and
        every session was ended.
      </p>
      <p>If this was not you, contact our support team now.</p>
      <p>
        <a href={link}>Open Seleto</a>
      </p>
      <p>Thank you,</p>
      <p>The Seleto team</p>
    </>
  );
}
