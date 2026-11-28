import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminMemberMessagesPage from './member-messages';

const mocks = vi.hoisted(() => ({
  testMutate: vi.fn(), bulkMutate: vi.fn(), reset: vi.fn(),
  sendingEnabled: true, audienceCount: 0, testPending: false,
}));
vi.mock('@clerk/react', () => ({ useAuth: () => ({ isLoaded: true, userId: 'admin-test' }) }));
vi.mock('@workspace/api-client-react', () => ({
  getGetCreatorAccessQueryKey: () => ['access'],
  getListMemberMessagesQueryKey: () => ['messages'],
  useGetCreatorAccess: () => ({ data: { isAdmin: true } }),
  useListMemberMessages: () => ({
    data: { sendingEnabled: mocks.sendingEnabled, audienceCount: mocks.audienceCount, items: [] },
  }),
  useSendMemberMessage: () => ({ mutate: mocks.bulkMutate, reset: mocks.reset, isPending: false }),
  useSendMemberMessageTest: () => ({ mutate: mocks.testMutate, reset: mocks.reset, isPending: mocks.testPending }),
}));

function composer() {
  render(<QueryClientProvider client={new QueryClient()}><AdminMemberMessagesPage /></QueryClientProvider>);
  fireEvent.change(screen.getByTestId('input-message-subject'), { target: { value: 'Draf uji' } });
  fireEvent.change(screen.getByTestId('input-message-body'), { target: { value: 'Isi <teks> & pesan' } });
}

describe('Member message self-test', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mocks.sendingEnabled = true;
    mocks.audienceCount = 0;
    mocks.testPending = false;
  });

  it('sends the draft without campaign identifiers, preserves it and never bulk-sends, even with no members', async () => {
    mocks.testMutate.mockImplementation((_variables, callbacks) => {
      callbacks.onSuccess({ recipientEmail: 'verified@example.test' });
    });
    composer();
    fireEvent.click(screen.getByTestId('button-test-message'));
    await waitFor(() => expect(mocks.testMutate).toHaveBeenCalledTimes(1));
    expect(mocks.testMutate.mock.calls[0][0]).toEqual({
      data: { subject: 'Draf uji', body: 'Isi <teks> & pesan' },
    });
    expect(mocks.bulkMutate).not.toHaveBeenCalled();
    expect(screen.getByTestId('input-message-subject')).toHaveValue('Draf uji');
    expect(screen.getByTestId('input-message-body')).toHaveValue('Isi <teks> & pesan');
    expect(screen.getByTestId('status-send-feedback')).toHaveTextContent('verified@example.test');
    expect(screen.getByTestId('status-send-feedback')).toHaveTextContent('Tidak ada kampanye');
    expect(sessionStorage.getItem('member-message:pending:admin-test')).toBeNull();
    expect(screen.getByTestId('button-review-message')).toBeDisabled();
  });

  it('keeps the draft and explains uncertainty without retrying or creating a campaign', () => {
    mocks.testMutate.mockImplementation((_variables, callbacks) => callbacks.onError({ status: 502 }));
    composer();
    fireEvent.click(screen.getByTestId('button-test-message'));
    expect(screen.getByTestId('status-send-feedback')).toHaveTextContent('Periksa kotak masuk');
    expect(screen.getByTestId('input-message-body')).toHaveValue('Isi <teks> & pesan');
    expect(mocks.testMutate).toHaveBeenCalledTimes(1);
    expect(mocks.bulkMutate).not.toHaveBeenCalled();
  });

  it('disables testing in development and preserves the separate campaign review action', () => {
    mocks.sendingEnabled = false;
    composer();
    expect(screen.getByTestId('button-test-message')).toBeDisabled();
    expect(screen.getByTestId('button-review-message')).toBeDisabled();
    fireEvent.click(screen.getByTestId('button-test-message'));
    expect(mocks.testMutate).not.toHaveBeenCalled();
  });

  it('blocks another test and campaign approval while a test is in flight', () => {
    mocks.audienceCount = 10;
    mocks.testPending = true;
    composer();
    expect(screen.getByTestId('button-test-message')).toBeDisabled();
    expect(screen.getByTestId('button-review-message')).toBeDisabled();
  });
});
