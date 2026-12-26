type Props = {
  readonly link: string;
};

export default function ChangeEmail({ link }: Props) {
  return (
    <>
      <h1>Confirm your new email address</h1>
      <p>Hello,</p>
      <p>
        We received a request to use this address for a Seleto account. The change takes effect only
        when you confirm it with the link below, within 24 hours:
      </p>
      <p>
        <a href={link} target="_blank">
          Confirm Email
        </a>
      </p>
      <p>If you did not request this change, you can safely ignore this email.</p>
      <p>Thank you,</p>
      <p>The Seleto team</p>
    </>
  );
}
