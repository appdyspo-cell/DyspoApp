import { FriendStatus } from 'src/app/models/models';
import { FriendsService } from 'src/app/services/friends.service';
import { FriendsPage } from './friends.page';

describe('FriendsPage', () => {
  let page: FriendsPage;

  beforeEach(() => {
    const friendService = Object.assign(Object.create(FriendsService.prototype), {
      userSvc: { userInfo: { uid: 'moi' } },
      friends: [
        { friend_uid: 'ami', friend_status: FriendStatus.FRIEND },
        { friend_uid: 'invite', friend_status: FriendStatus.INVITED },
        { friend_uid: 'recu', friend_status: FriendStatus.SUGGESTED },
      ],
    });
    page = Object.assign(Object.create(FriendsPage.prototype), {
      friendService,
      autocompleteItems: [],
      allOtherUsers: [
        { uid: 'ami', firstname: 'Jérôme ', lastname: 'Petit' },
        { uid: 'invite', firstname: 'Julien', lastname: 'Cassar' },
        { uid: 'sansnom', firstname: 'Julie' },
      ],
    });
  });

  const search = (text: string) => {
    page.inputSearch = text;
    page.updateSearchResults();
    return page.autocompleteItems.map((u) => u.uid);
  };

  it('cherche par prénom et nom, dans les deux sens', () => {
    expect(search('julien cas')).toEqual(['invite']);
    expect(search('Cassar  Julien')).toEqual(['invite']);
  });
  it('ignore les accents', () => expect(search('jerome petit')).toEqual(['ami']));
  it('accepte un membre sans nom de famille', () => expect(search('julie')).toEqual(['invite', 'sansnom']));
  it('vide les résultats avec le champ', () => {
    search('julien');
    expect(search('')).toEqual([]);
  });

  it("n'ouvre le calendrier qu'aux amis ayant accepté", () => {
    expect(['ami', 'invite', 'recu', 'inconnu'].map((uid) => page.isConfirmedFriend(uid))).toEqual([
      true, false, false, false,
    ]);
  });
});
