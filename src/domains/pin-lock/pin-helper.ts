import PinModal from './pin-lock.svelte'
import { openModal } from '../../components/backdrop/BackdropStore2'

import { Interact } from '../../store/interact'

type OpenPinLockProps = {
  canClose?: boolean
  title?: string
  isMatch: Function
}

export const openPinLock = async (props: OpenPinLockProps) => {
  return new Promise((resolve) => {
    openModal({
      id: 'pin-lock',
      position: 'center',
      component: PinModal,
      tappable: props.canClose,
      // Closed (Back, a tap outside) while setting a PIN: no PIN (the Settings toggle waited
      // forever and looked on). The start-up lock can't be closed, so it never resolves this way
      onClose: props.canClose ? () => resolve(undefined) : undefined,
      componentProps: {
        title: props.title,
        canClose: props.canClose,

        onPin: (pin) => {
          if (props.isMatch(pin)) {
            resolve(pin)
          } else {
            Interact.error('Invalid Pin. Try again')
          }
        },
      },
    })
  })
}
